import time
from types import SimpleNamespace

import jwt
import pytest
from fastapi.testclient import TestClient

from app import main

SECRET = "test-secret-with-at-least-32-bytes!!"
URL = "https://unit.supabase.co"
USER_A, USER_B = "11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"


def bearer(sub=USER_A, ttl=600):
    claims = {"sub": sub, "aud": "authenticated", "iss": f"{URL}/auth/v1", "exp": int(time.time()) + ttl, "role": "authenticated"}
    return {"Authorization": "Bearer " + jwt.encode(claims, SECRET, algorithm="HS256")}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", URL)
    monkeypatch.setenv("SUPABASE_JWT_SECRET", SECRET)
    async def fake(*args, **kwargs):
        return SimpleNamespace(text="ok", model="fake", used_fallback=False, attempts=1)
    monkeypatch.setattr(main, "generate_fairy_response", fake)
    with TestClient(main.app) as c:
        yield c


def open_session(c, headers=None):
    return c.post("/api/ai/sessions", headers=headers or {}).json()["session_id"]


def send(c, sid, headers=None):
    return c.post(f"/api/ai/sessions/{sid}/messages", json={"message": "hi"}, headers=headers or {})


def test_missing_invalid_and_expired_tokens(client):
    assert client.get("/api/me").status_code == 401
    assert client.post("/api/ai/sessions", headers={"Authorization": "Bearer nonsense"}).status_code == 401
    assert client.get("/api/me", headers=bearer(ttl=-60)).status_code == 401
    assert client.get("/api/me", headers=bearer()).json()["id"] == USER_A


def test_sessions_are_private_between_guest_and_users(client):
    sid = open_session(client, bearer())
    assert send(client, sid).status_code == 404
    assert send(client, sid, bearer(USER_B)).status_code == 404
    assert client.delete(f"/api/ai/sessions/{sid}", headers=bearer(USER_B)).status_code == 404
    assert send(client, sid, bearer()).status_code == 200


def test_guest_message_limit_and_separate_user_limit(client, monkeypatch):
    monkeypatch.setenv("AI_GUEST_PER_MINUTE", "2")
    sid = open_session(client)
    assert [send(client, sid).status_code for _ in range(3)] == [200, 200, 429]
    assert int(send(client, sid).headers["Retry-After"]) >= 1
    assert send(client, open_session(client, bearer()), bearer()).status_code == 200


def test_new_session_does_not_reset_the_daily_quota(client, monkeypatch):
    monkeypatch.setenv("AI_GUEST_PER_DAY", "1")
    assert send(client, open_session(client)).status_code == 200
    assert send(client, open_session(client)).status_code == 429


def test_session_creation_is_capped(client, monkeypatch):
    monkeypatch.setenv("AI_MAX_SESSIONS_PER_USER", "2")
    first, _, _ = (open_session(client) for _ in range(3))
    assert send(client, first).status_code == 404  # oldest one was evicted
    monkeypatch.setenv("AI_SESSIONS_PER_MINUTE", "3")
    assert client.post("/api/ai/sessions").status_code == 429


def test_global_session_cap(client, monkeypatch):
    monkeypatch.setenv("AI_MAX_SESSIONS_TOTAL", "1")
    open_session(client)
    assert client.post("/api/ai/sessions", headers=bearer()).status_code == 503


def test_api_wide_limit(client, monkeypatch):
    monkeypatch.setenv("API_RATE_PER_MINUTE", "2")
    assert [client.get("/api/health").status_code for _ in range(3)] == [200, 200, 429]


def test_payload_size_type_and_shape(client):
    url = "/api/ai/knowledge/search"
    assert client.post(url, content=b"x" * 300_000, headers={"Content-Type": "application/json"}).status_code == 413
    assert client.post(url, content=iter([b"x" * 200_000, b"x" * 200_000]), headers={"Content-Type": "application/json"}).status_code == 413
    assert client.post(url, content=b'{"query":"a"}', headers={"Content-Type": "text/plain"}).status_code == 415
    assert client.post(url, content=b"{bad", headers={"Content-Type": "application/json"}).status_code == 422
    assert client.post(url, json={"query": "x" * 2001}).status_code == 422


def test_headers_and_hidden_docs(client):
    r = client.get("/api/health", headers={"X-Request-ID": "a b" * 100})
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert "frame-ancestors 'none'" in r.headers["Content-Security-Policy"]
    assert r.headers["Cache-Control"] == "no-store"
    assert len(r.headers["X-Request-ID"]) == 36
    assert client.get("/openapi.json").status_code == 404
    assert "access-control-allow-origin" not in client.get("/api/health", headers={"Origin": "https://evil.example"}).headers


def test_worker_script_gets_the_restrictive_csp(client):
    policy = client.get("/assets/python-runtime.worker-abc.js").headers["Content-Security-Policy"]
    assert "default-src 'none'" in policy and "'unsafe-eval'" not in policy
