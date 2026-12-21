import os
from pathlib import Path
from uuid import uuid4
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import Response
from app.auth import CurrentUser
from app.ai_sessions import SessionBusy, SessionNotFound, SessionStore, get_session_settings
from app.gemini import GeminiGenerationError, GeminiNotConfiguredError, generate_fairy_response

BACKEND_DIR=Path(__file__).resolve().parents[1]
PROJECT_ROOT=BACKEND_DIR.parent
WEB_DIST_DIR=PROJECT_ROOT/"apps"/"web"/"dist"
load_dotenv(BACKEND_DIR/".env")

def get_allowed_origins() -> list[str]:
    raw=os.getenv("CORS_ORIGINS","http://localhost:5173,http://127.0.0.1:5173")
    return [x.strip() for x in raw.split(",") if x.strip()]

app=FastAPI(title="VERDANT API",version="0.2.0",description="Network, authentication, and Fairy AI session API.")
app.add_middleware(CORSMiddleware,allow_origins=get_allowed_origins(),allow_credentials=True,allow_methods=["GET","POST","PUT","PATCH","DELETE","OPTIONS"],allow_headers=["Authorization","Content-Type"])

@app.middleware("http")
async def cross_origin_isolation_headers(request,call_next)->Response:
    response=await call_next(request)
    response.headers["Cross-Origin-Opener-Policy"]="same-origin"
    response.headers["Cross-Origin-Embedder-Policy"]="require-corp"
    return response

@app.on_event("startup")
async def initialize_session_store():
    ttl,limit=get_session_settings(); app.state.fairy_sessions=SessionStore(ttl,limit)

def get_sessions()->SessionStore:
    store=getattr(app.state,"fairy_sessions",None)
    if store is None:
        ttl,limit=get_session_settings(); store=SessionStore(ttl,limit); app.state.fairy_sessions=store
    return store

class MessageRequest(BaseModel):
    message: str=Field(min_length=1,max_length=12000)
    additional_context: str|None=Field(default=None,max_length=20000)

@app.get("/api/health",tags=["health"])
async def health_check()->dict[str,str]: return {"status":"ok","service":"verdant-api"}

@app.get("/api/me",tags=["auth"])
def current_user(user:CurrentUser)->dict[str,str|None]: return {"id":user.id,"email":user.email,"role":user.role}

@app.post("/api/ai/sessions",status_code=status.HTTP_201_CREATED,tags=["fairy"])
async def open_fairy_session(user:CurrentUser)->dict:
    session=await get_sessions().open(user.id)
    return {"session_id":session.session_id,"status":"ACTIVE"}

@app.delete("/api/ai/sessions/{session_id}",status_code=status.HTTP_204_NO_CONTENT,tags=["fairy"])
async def close_fairy_session(session_id:str,user:CurrentUser)->Response:
    try: await get_sessions().close(session_id,user.id)
    except SessionNotFound: raise HTTPException(404,"Fairy session not found or expired.") from None
    except SessionBusy: raise HTTPException(409,"Cannot close a session while a request is processing.") from None
    return Response(status_code=204)

@app.post("/api/ai/sessions/{session_id}/messages",tags=["fairy"])
async def send_fairy_message(session_id:str,payload:MessageRequest,user:CurrentUser)->dict:
    request_id=str(uuid4())
    if not payload.message.strip():
        raise HTTPException(422, "message must not be blank.")
    try: session=await get_sessions().get(session_id,user.id)
    except SessionNotFound: raise HTTPException(404,"Fairy session not found or expired.") from None
    if session.lock.locked():
        raise HTTPException(409,detail={"status":"session_busy","message":"A message is already being processed in this Fairy session."},headers={"Retry-After":"1"})
    await session.lock.acquire()
    try:
        try:
            reply=await generate_fairy_response(payload.message,additional_context=payload.additional_context,history=list(session.history))
        except GeminiNotConfiguredError:
            raise HTTPException(503,detail={"status":"temporarily_unavailable","request_id":request_id,"message":"Fairy chưa được cấu hình để trả lời. Vui lòng thử lại sau.","retryable":False}) from None
        except GeminiGenerationError as error:
            headers={"Retry-After":str(error.retry_after)} if error.retry_after else None
            raise HTTPException(503,detail={"status":"temporarily_unavailable","request_id":request_id,"message":"Fairy đang tạm thời không thể trả lời. Hãy thử lại sau nhé!","retryable":error.retryable,"retry_after":error.retry_after},headers=headers) from None
        get_sessions().append_exchange(session,payload.message.strip(),reply.text)
        return {"success":True,"status":"completed","request_id":request_id,"session_id":session_id,"response":reply.text,"model":reply.model,"used_fallback":reply.used_fallback,"attempts":reply.attempts}
    finally: session.lock.release()

class VerdantStaticFiles(StaticFiles):
    async def get_response(self,path:str,scope):
        try: return await super().get_response(path,scope)
        except StarletteHTTPException as error:
            if error.status_code!=404 or Path(path).suffix: raise
            return await super().get_response("index.html",scope)

if WEB_DIST_DIR.is_dir(): app.mount("/",VerdantStaticFiles(directory=WEB_DIST_DIR,html=True),name="web")
