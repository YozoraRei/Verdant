import logging
import os
import re
import time
from contextvars import Token
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import JSONResponse, Response

from app.auth import CurrentUser, OptionalCurrentUser
from app.ai_sessions import SessionBusy, SessionLimit, SessionNotFound, SessionStore, get_session_settings
from app.security import RequestGuard, SlidingWindow, setting
from app.gemini import GeminiGenerationError, GeminiNotConfiguredError, generate_fairy_response
from app.observability import configure_observability_logging, request_id_context
from app.rag.keyword_search import KeywordKnowledgeBase

configure_observability_logging()
logger = logging.getLogger("verdant.fairy")
BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
WEB_DIST_DIR = PROJECT_ROOT / "apps" / "web" / "dist"
load_dotenv(BACKEND_DIR / ".env")


def get_allowed_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    # "*" is refused: with credentials enabled it would let any site call the API as the player.
    return [x.strip() for x in raw.split(",") if x.strip() and x.strip() != "*"]


_DOCS = os.getenv("ENABLE_API_DOCS") == "1"
app = FastAPI(title="VERDANT API", version="0.2.0", description="Network, authentication, and Fairy AI session API.",
              docs_url="/docs" if _DOCS else None, redoc_url=None, openapi_url="/openapi.json" if _DOCS else None)
app.add_middleware(RequestGuard)  # added before CORS so that its rejections still carry CORS headers
app.add_middleware(CORSMiddleware, allow_origins=get_allowed_origins(), allow_credentials=True,
                   allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                   allow_headers=["Authorization", "Content-Type", "X-Request-ID"], expose_headers=["X-Request-ID"])


@app.middleware("http")
async def request_observability(request: Request, call_next):
    supplied = request.headers.get("X-Request-ID", "")
    request_id = supplied if re.fullmatch(r"[A-Za-z0-9._-]{1,64}", supplied) else str(uuid4())
    token: Token = request_id_context.set(request_id)
    started = time.perf_counter()
    logger.info("http.request.started", extra={"request_id": request_id, "method": request.method, "path": request.url.path})
    try:
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        logger.info("http.request.completed", extra={"request_id": request_id, "method": request.method, "path": request.url.path,
                     "status_code": response.status_code, "duration_ms": round((time.perf_counter() - started) * 1000, 2)})
        return response
    except Exception:
        logger.exception("http.request.failed", extra={"request_id": request_id, "method": request.method,
                         "path": request.url.path, "duration_ms": round((time.perf_counter() - started) * 1000, 2)})
        raise
    finally:
        request_id_context.reset(token)


def get_limiter() -> SlidingWindow:
    limiter = getattr(app.state, "limiter", None)
    if limiter is None:
        limiter = app.state.limiter = SlidingWindow()
    return limiter


def client_ip(request: Request) -> str:
    # Uvicorn already applies X-Forwarded-For from trusted proxies (FORWARDED_ALLOW_IPS, default 127.0.0.1).
    return request.client.host if request and request.client else "unknown"


def too_many(retry_after: int) -> HTTPException:
    return HTTPException(429, detail={"status": "rate_limited", "retry_after": retry_after,
                         "message": "Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau."},
                         headers={"Retry-After": str(retry_after)})


def enforce(*rules: tuple[str, int, float]) -> None:
    wait = get_limiter().check(*rules)
    if wait is not None:
        raise too_many(wait)


@app.middleware("http")
async def api_rate_limit(request: Request, call_next):
    """Per-IP ceiling on the whole API, applied before token verification."""
    if request.url.path.startswith("/api/") and request.method != "OPTIONS":
        wait = get_limiter().check((f"api:{client_ip(request)}", setting("API_RATE_PER_MINUTE", 120), 60))
        if wait is not None:
            return JSONResponse({"detail": "Too many requests."}, 429, headers={"Retry-After": str(wait)})
    return await call_next(request)


# The Python worker may only talk to this origin and the Pyodide CDN, and may not eval JavaScript.
WORKER_CSP = ("default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; "
              "connect-src 'self' https://cdn.jsdelivr.net")
PAGE_CSP = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"


@app.middleware("http")
async def cross_origin_isolation_headers(request, call_next) -> Response:
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = WORKER_CSP if "python-runtime.worker" in request.url.path else PAGE_CSP
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Embedder-Policy"] = "require-corp"
    return response


def create_knowledge_base() -> KeywordKnowledgeBase:
    options = {}
    for env_name, option_name in (("RAG_MIN_SCORE", "min_score"), ("RAG_MIN_QUERY_COVERAGE", "min_query_coverage"),
                                  ("RAG_MAX_PER_SOURCE", "max_per_source")):
        raw_value = os.getenv(env_name)
        if raw_value is None or not raw_value.strip():
            continue
        try:
            options[option_name] = float(raw_value) if option_name != "max_per_source" else int(raw_value)
        except ValueError:
            logger.warning("fairy.rag.invalid_setting", extra={"setting": env_name, "configured_value": raw_value})
    return KeywordKnowledgeBase(**options)


@app.on_event("startup")
async def initialize_session_store():
    ttl, limit = get_session_settings()
    app.state.fairy_sessions = SessionStore(ttl, limit)
    app.state.fairy_knowledge_base = create_knowledge_base()
    app.state.limiter = SlidingWindow()
    logger.info("fairy.session_store.initialized", extra={"ttl_seconds": ttl, "max_history": limit})
    logger.info("fairy.rag.index.loaded", extra={"documents": len(app.state.fairy_knowledge_base.documents)})


def get_sessions() -> SessionStore:
    store = getattr(app.state, "fairy_sessions", None)
    if store is None:
        ttl, limit = get_session_settings()
        store = SessionStore(ttl, limit)
        app.state.fairy_sessions = store
    return store


def _validate_player_text(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip()
    if any(ord(char) < 32 and char not in "\n\r\t" for char in normalized):
        raise ValueError("Text contains unsupported control characters.")
    return normalized


class MessageRequest(BaseModel):
    message: str = Field(min_length=1, max_length=12000)
    additional_context: str | None = Field(default=None, max_length=20000)

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str) -> str:
        normalized = _validate_player_text(value)
        if not normalized:
            raise ValueError("message must not be blank.")
        return normalized

    @field_validator("additional_context")
    @classmethod
    def validate_context(cls, value: str | None) -> str | None:
        return _validate_player_text(value)


class KnowledgeSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    top_k: int = Field(default=5, ge=1, le=10)


def get_knowledge_base() -> KeywordKnowledgeBase:
    knowledge_base = getattr(app.state, "fairy_knowledge_base", None)
    if knowledge_base is None:
        knowledge_base = create_knowledge_base()
        app.state.fairy_knowledge_base = knowledge_base
    return knowledge_base


@app.post("/api/ai/knowledge/search", tags=["fairy"])
async def search_fairy_knowledge(payload: KnowledgeSearchRequest, request: Request, user: OptionalCurrentUser) -> dict:
    who = user.id if user else f"ip:{client_ip(request)}"
    enforce((f"search:{who}", setting("KNOWLEDGE_RATE_PER_MINUTE", 30), 60))
    hits = get_knowledge_base().search(payload.query, payload.top_k)
    logger.info("fairy.rag.search.completed", extra={"request_id": request_id_context.get(),
                "query_chars": len(payload.query), "result_count": len(hits)})
    return {"success": True, "query": payload.query, "results": [
        {"source": hit.source, "title": hit.title, "score": hit.score, "category": hit.category,
         "url": hit.url, "content": hit.content, "matched_concepts": hit.matched_concepts,
         "query_concepts": hit.query_concepts, "query_coverage": round(hit.query_coverage, 4)} for hit in hits]}


@app.get("/api/health", tags=["health"])
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "verdant-api"}


@app.get("/api/me", tags=["auth"])
def current_user(user: CurrentUser) -> dict[str, str | None]:
    return {"id": user.id, "email": user.email, "role": user.role}


@app.post("/api/ai/sessions", status_code=status.HTTP_201_CREATED, tags=["fairy"])
async def open_fairy_session(request: Request, user: OptionalCurrentUser) -> dict:
    who = user.id if user else f"ip:{client_ip(request)}"
    enforce((f"open:{who}", setting("AI_SESSIONS_PER_MINUTE", 5), 60))
    try:
        session = await get_sessions().open(user.id if user else "guest", who,
                                            setting("AI_MAX_SESSIONS_PER_USER", 3), setting("AI_MAX_SESSIONS_TOTAL", 500))
    except SessionLimit:
        raise HTTPException(503, "Fairy is busy. Please try again later.", headers={"Retry-After": "60"}) from None
    logger.info("fairy.session.opened", extra={"request_id": request_id_context.get(), "session_id": session.session_id})
    return {"session_id": session.session_id, "status": "ACTIVE"}


@app.delete("/api/ai/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["fairy"])
async def close_fairy_session(session_id: str, user: OptionalCurrentUser) -> Response:
    try:
        await get_sessions().close(session_id, user.id if user else "guest")
        logger.info("fairy.session.closed", extra={"request_id": request_id_context.get(), "session_id": session_id})
    except SessionNotFound:
        logger.warning("fairy.session.close_not_found", extra={"request_id": request_id_context.get(), "session_id": session_id})
        raise HTTPException(404, "Fairy session not found or expired.") from None
    except SessionBusy:
        logger.warning("fairy.session.close_busy", extra={"request_id": request_id_context.get(), "session_id": session_id})
        raise HTTPException(409, "Cannot close a session while a request is processing.") from None
    return Response(status_code=204)


@app.post("/api/ai/sessions/{session_id}/messages", tags=["fairy"])
async def send_fairy_message(session_id: str, payload: MessageRequest, user: OptionalCurrentUser, request: Request = None) -> dict:
    request_id = request_id_context.get() or str(uuid4())
    logger.info("fairy.message.received", extra={"request_id": request_id, "session_id": session_id,
                "message_chars": len(payload.message), "context_chars": len(payload.additional_context or "")})
    try:
        session = await get_sessions().get(session_id, user.id if user else "guest")
    except SessionNotFound:
        logger.warning("fairy.session.lookup_failed", extra={"request_id": request_id, "session_id": session_id})
        raise HTTPException(404, "Fairy session not found or expired.") from None

    if session.lock.locked():
        logger.warning("fairy.message.rejected_busy", extra={"request_id": request_id, "session_id": session_id})
        raise HTTPException(409, detail={"status": "session_busy",
                            "message": "A message is already being processed in this Fairy session."},
                            headers={"Retry-After": "1"})
    who = user.id if user else f"ip:{client_ip(request)}"
    kind, per_minute, per_day = ("USER", 15, 200) if user else ("GUEST", 6, 30)
    enforce((f"msg:{who}", setting(f"AI_{kind}_PER_MINUTE", per_minute), 60),
            (f"day:{who}", setting(f"AI_{kind}_PER_DAY", per_day), 86_400),
            ("day:all", setting("AI_GLOBAL_PER_DAY", 1000), 86_400))
    await session.lock.acquire()
    try:
        logger.info("fairy.gemini.request.started", extra={"request_id": request_id, "session_id": session_id,
                    "history_items": len(session.history)})
        try:
            # Retrieval query is derived from player turns only; retrieved chunks are serialized as
            # reference data by gemini._build_player_payload and cannot become privileged instructions.
            retrieval_query = " ".join([item.get("content", "") for item in session.history[-4:]
                                        if item.get("role") == "user"] + [payload.message])
            configured_top_k = os.getenv("RAG_TOP_K")
            knowledge_context, knowledge_hits = get_knowledge_base().build_context(
                retrieval_query, top_k=max(1, min(10, int(configured_top_k))) if configured_top_k else None,
                max_chars=max(1000, int(os.getenv("RAG_MAX_CONTEXT_CHARS", "12000"))))
            logger.info("fairy.rag.context.built", extra={"request_id": request_id, "session_id": session_id,
                        "hit_count": len(knowledge_hits), "context_chars": len(knowledge_context)})
            reply = await generate_fairy_response(payload.message, additional_context=payload.additional_context,
                                                  knowledge_context=knowledge_context, history=list(session.history))
        except GeminiNotConfiguredError:
            logger.error("fairy.gemini.not_configured", extra={"request_id": request_id, "session_id": session_id})
            raise HTTPException(503, detail={"status": "temporarily_unavailable", "request_id": request_id,
                                "message": "Fairy chưa được cấu hình để trả lời. Vui lòng thử lại sau.",
                                "retryable": False}) from None
        except GeminiGenerationError as error:
            logger.exception("fairy.gemini.request.failed", extra={"request_id": request_id,
                             "session_id": session_id, "retryable": error.retryable})
            headers = {"Retry-After": str(error.retry_after)} if error.retry_after else None
            raise HTTPException(503, detail={"status": "temporarily_unavailable", "request_id": request_id,
                                "message": "Fairy đang tạm thời không thể trả lời. Hãy thử lại sau nhé!",
                                "retryable": error.retryable, "retry_after": error.retry_after},
                                headers=headers) from None
        get_sessions().append_exchange(session, payload.message, reply.text)
        logger.info("fairy.gemini.request.completed", extra={"request_id": request_id, "session_id": session_id,
                    "model": reply.model, "used_fallback": reply.used_fallback, "attempts": reply.attempts,
                    "response_chars": len(reply.text)})
        return {"success": True, "status": "completed", "request_id": request_id, "session_id": session_id,
                "response": reply.text, "model": reply.model, "used_fallback": reply.used_fallback,
                "attempts": reply.attempts}
    finally:
        session.lock.release()


class VerdantStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as error:
            if error.status_code != 404 or Path(path).suffix:
                raise
            return await super().get_response("index.html", scope)


if WEB_DIST_DIR.is_dir():
    app.mount("/", VerdantStaticFiles(directory=WEB_DIST_DIR, html=True), name="web")
