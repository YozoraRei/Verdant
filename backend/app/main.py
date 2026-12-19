import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.responses import Response

from app.auth import CurrentUser


BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
WEB_DIST_DIR = PROJECT_ROOT / "apps" / "web" / "dist"
load_dotenv(BACKEND_DIR / ".env")


def get_allowed_origins() -> list[str]:
    raw_origins = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    )
    return [origin.strip() for origin in raw_origins.split(",") if origin.strip()]


app = FastAPI(
    title="VERDANT API",
    version="0.1.0",
    description="Network and authentication foundation for VERDANT.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def cross_origin_isolation_headers(request, call_next) -> Response:
    response = await call_next(request)
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Embedder-Policy"] = "require-corp"
    return response


@app.get("/api/health", tags=["health"])
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "verdant-api"}


@app.get("/api/me", tags=["auth"])
def current_user(user: CurrentUser) -> dict[str, str | None]:
    """Protected: echoes the identity taken from the verified Supabase access token."""
    return {"id": user.id, "email": user.email, "role": user.role}


class VerdantStaticFiles(StaticFiles):
    """Serve built assets and route client-side navigation back to index.html."""

    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as error:
            if error.status_code != 404 or Path(path).suffix:
                raise
            return await super().get_response("index.html", scope)


if WEB_DIST_DIR.is_dir():
    app.mount("/", VerdantStaticFiles(directory=WEB_DIST_DIR, html=True), name="web")
