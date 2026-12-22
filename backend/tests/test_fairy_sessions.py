import asyncio
import pytest
from fastapi.testclient import TestClient
from app import main
from app.ai_sessions import SessionBusy, SessionNotFound, SessionStore
from app.auth import AuthenticatedUser, get_optional_current_user
from fastapi import HTTPException
from app.gemini import GeminiGenerationError, _error_info, get_model_chain

@pytest.fixture
def client(monkeypatch):
    async def fake_user():
        return AuthenticatedUser(id="user-a",email=None,role="authenticated")
    main.app.dependency_overrides[get_optional_current_user]=fake_user
    with TestClient(main.app) as c:
        yield c
    main.app.dependency_overrides.clear()

def test_open_close_and_expired_session(client):
    sid=client.post("/api/ai/sessions").json()["session_id"]
    assert client.delete(f"/api/ai/sessions/{sid}").status_code==204
    assert client.post(f"/api/ai/sessions/{sid}/messages",json={"message":"hello"}).status_code==404

def test_successful_message_persists_history_only_after_response(client,monkeypatch):
    async def good(message,**kwargs):
        return type("Reply",(),{"text":"Fairy answer","model":"primary","used_fallback":False,"attempts":1})()
    monkeypatch.setattr(main,"generate_fairy_response",good)
    sid=client.post("/api/ai/sessions").json()["session_id"]
    r=client.post(f"/api/ai/sessions/{sid}/messages",json={"message":"Hi"})
    assert r.status_code==200 and r.json()["status"]=="completed"
    assert main.get_sessions()._sessions[sid].history==[{"role":"user","content":"Hi"},{"role":"assistant","content":"Fairy answer"}]

def test_all_models_failed_returns_structured_fallback_without_history(client,monkeypatch):
    async def fail(message,**kwargs): raise GeminiGenerationError("quota exhausted",retryable=True,retry_after=60)
    monkeypatch.setattr(main,"generate_fairy_response",fail)
    sid=client.post("/api/ai/sessions").json()["session_id"]
    r=client.post(f"/api/ai/sessions/{sid}/messages",json={"message":"Help"})
    assert r.status_code==503
    assert r.json()["detail"]["status"]=="temporarily_unavailable"
    assert r.json()["detail"]["retryable"] is True
    assert r.headers["retry-after"]=="60"
    assert main.get_sessions()._sessions[sid].history==[]

def test_session_is_owned_by_authenticated_user(client,monkeypatch):
    sid=client.post("/api/ai/sessions").json()["session_id"]
    async def other_user(): return AuthenticatedUser(id="user-b",email=None,role="authenticated")
    main.app.dependency_overrides[get_optional_current_user]=other_user
    assert client.post(f"/api/ai/sessions/{sid}/messages",json={"message":"intrude"}).status_code==404

def test_two_concurrent_messages_on_same_session_second_gets_409(client,monkeypatch):
    entered=asyncio.Event()
    release=asyncio.Event()

    async def slow(message,**kwargs):
        entered.set()
        await release.wait()
        return type("Reply",(),{"text":"ok","model":"primary","used_fallback":False,"attempts":1})()

    monkeypatch.setattr(main,"generate_fairy_response",slow)

    async def scenario():
        store=SessionStore()
        main.app.state.fairy_sessions=store
        session=await store.open("user-a")
        first=asyncio.create_task(main.send_fairy_message(
            session.session_id,
            main.MessageRequest(message="first"),
            AuthenticatedUser("user-a",None,"authenticated"),
        ))
        try:
            await asyncio.wait_for(entered.wait(),timeout=1)
            with pytest.raises(HTTPException) as error:
                await main.send_fairy_message(
                    session.session_id,
                    main.MessageRequest(message="second"),
                    AuthenticatedUser("user-a",None,"authenticated"),
                )
            assert error.value.status_code==409
        finally:
            release.set()
        assert (await first)["response"]=="ok"

    asyncio.run(scenario())
def test_two_different_sessions_do_not_share_history(client,monkeypatch):
    async def good(message,**kwargs):
        assert kwargs["history"]==[]
        return type("Reply",(),{"text":message,"model":"primary","used_fallback":False,"attempts":1})()
    monkeypatch.setattr(main,"generate_fairy_response",good)
    first=client.post("/api/ai/sessions").json()["session_id"]
    second=client.post("/api/ai/sessions").json()["session_id"]
    assert client.post(f"/api/ai/sessions/{first}/messages",json={"message":"one"}).status_code==200
    assert client.post(f"/api/ai/sessions/{second}/messages",json={"message":"two"}).status_code==200

def test_session_ttl_and_owner_are_enforced():
    async def scenario():
        store=SessionStore(ttl_seconds=1)
        session=await store.open("user-a")
        with pytest.raises(SessionNotFound): await store.get(session.session_id,"user-b")
        session.last_activity_at-=2
        with pytest.raises(SessionNotFound): await store.get(session.session_id,"user-a")
    asyncio.run(scenario())

def test_closing_busy_session_is_rejected():
    async def scenario():
        store=SessionStore(); session=await store.open("user-a")
        await session.lock.acquire()
        with pytest.raises(SessionBusy): await store.close(session.session_id,"user-a")
        session.lock.release()
    asyncio.run(scenario())

def test_model_chain_is_ordered_and_deduplicated(monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL","primary")
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS","fallback-a, fallback-b,primary,,fallback-a")
    monkeypatch.delenv("GEMINI_FALLBACK_MODEL",raising=False)
    assert get_model_chain()==["primary","fallback-a","fallback-b"]

def test_daily_quota_is_not_retried_but_rpm_and_timeout_are():
    assert _error_info(RuntimeError("Requests per day quota exceeded"))[0:2]==("daily_quota",False)
    assert _error_info(RuntimeError("GenerateRequestsPerDayPerProject"))[0:2]==("daily_quota",False)
    assert _error_info(RuntimeError("Requests per minute limit"))[0:2]==("rate_limit",True)
    assert _error_info(RuntimeError("GenerateRequestsPerMinutePerProject"))[0:2]==("rate_limit",True)
    assert _error_info(TimeoutError("timed out"))[0:2]==("timeout",True)

def test_generation_falls_through_ordered_models(monkeypatch):
    from app import gemini
    monkeypatch.setenv("GEMINI_API_KEY","test-key")
    monkeypatch.setenv("GEMINI_MODEL","primary")
    monkeypatch.setenv("GEMINI_FALLBACK_MODELS","fallback-one,fallback-two")
    monkeypatch.setenv("GEMINI_MAX_RETRIES_PER_MODEL","0")
    calls=[]
    class Models:
        async def generate_content(self,model,**kwargs):
            calls.append(model)
            if model=="primary":
                raise RuntimeError("model unavailable")
            return type("Response",(),{"text":"fallback answer"})()
    class AsyncClient:
        models=Models()
        async def __aenter__(self): return self
        async def __aexit__(self,*args): return False
    class Client:
        def __init__(self,**kwargs): self.aio=AsyncClient()
    monkeypatch.setattr(gemini.genai,"Client",Client)
    async def scenario():
        reply=await gemini.generate_fairy_response("question")
        assert reply.text=="fallback answer"
        assert reply.model=="fallback-one"
        assert reply.used_fallback is True
        assert reply.attempts==2
    asyncio.run(scenario())

def test_two_separate_sessions_can_process_concurrently(client,monkeypatch):
    entered=asyncio.Event()
    release=asyncio.Event()
    active=0
    peak=0

    async def parallel(message,**kwargs):
        nonlocal active,peak
        active+=1
        peak=max(peak,active)
        if active==2: entered.set()
        await release.wait()
        active-=1
        return type("Reply",(),{"text":message,"model":"primary","used_fallback":False,"attempts":1})()

    monkeypatch.setattr(main,"generate_fairy_response",parallel)

    async def scenario():
        store=SessionStore()
        main.app.state.fairy_sessions=store
        sessions=[await store.open("user-a") for _ in range(2)]
        tasks=[
            asyncio.create_task(main.send_fairy_message(
                session.session_id,
                main.MessageRequest(message=f"m{i}"),
                AuthenticatedUser("user-a",None,"authenticated"),
            ))
            for i,session in enumerate(sessions)
        ]
        try:
            await asyncio.wait_for(entered.wait(),timeout=1)
        finally:
            release.set()
        results=await asyncio.gather(*tasks)
        assert all(item["status"]=="completed" for item in results)
        assert peak==2

    asyncio.run(scenario())
def test_whitespace_only_message_is_rejected(client):
    sid=client.post("/api/ai/sessions").json()["session_id"]
    response=client.post(f"/api/ai/sessions/{sid}/messages",json={"message":"   "})
    assert response.status_code==422


def test_message_request_normalizes_whitespace_and_rejects_control_chars():
    assert main.MessageRequest(message="  hello  ").message == "hello"
    with pytest.raises(ValueError):
        main.MessageRequest(message="hello\\x00world")
    with pytest.raises(ValueError):
        main.MessageRequest(message="   ")


def test_message_request_enforces_context_size():
    with pytest.raises(ValueError):
        main.MessageRequest(message="hello", additional_context="x" * 20001)
