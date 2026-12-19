"""Exercises the real PyJWKClient against a local HTTP server that serves a JWKS document (no mocks)."""
import json
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app import auth
from app.main import app


def _jwks_for(*keys_by_kid):
    keys = []
    for kid, key in keys_by_kid:
        jwk = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(key.public_key()))
        jwk.update({"kid": kid, "alg": "ES256", "use": "sig"})
        keys.append(jwk)
    return {"keys": keys}


@pytest.fixture
def jwks_server():
    state = {"jwks": {"keys": []}, "hits": 0}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            state["hits"] += 1
            body = json.dumps(state["jwks"]).encode()
            self.send_response(200 if self.path == "/auth/v1/.well-known/jwks.json" else 404)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    state["url"] = f"http://127.0.0.1:{server.server_port}"
    yield state
    server.shutdown()


def _token(key, kid, issuer, user_id):
    now = int(time.time())
    return jwt.encode({"sub": user_id, "aud": "authenticated", "iss": f"{issuer}/auth/v1", "exp": now + 600, "role": "authenticated"},
                      key, algorithm="ES256", headers={"kid": kid})


def test_real_jwks_fetch_verifies_token_and_survives_key_rotation(jwks_server, monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", jwks_server["url"])
    monkeypatch.delenv("SUPABASE_JWT_SECRET", raising=False)
    auth._jwks_client.cache_clear()
    client = TestClient(app)
    user = str(uuid.uuid4())

    key1 = ec.generate_private_key(ec.SECP256R1())
    jwks_server["jwks"] = _jwks_for(("k1", key1))
    r = client.get("/api/me", headers={"Authorization": "Bearer " + _token(key1, "k1", jwks_server["url"], user)})
    assert r.status_code == 200 and r.json()["id"] == user

    # Second request is served from the cache.
    hits = jwks_server["hits"]
    client.get("/api/me", headers={"Authorization": "Bearer " + _token(key1, "k1", jwks_server["url"], user)})
    assert jwks_server["hits"] == hits

    # Newer PyJWT rate-limits refetches for unknown key ids (protects Supabase from forged-kid floods); disable that wait in the test.
    jwks_client = auth._jwks_client(auth.load_auth_settings().jwks_url)
    jwks_client.cooldown_duration = 0

    # Supabase rotates to a new key: an unknown kid triggers one refetch and then verifies.
    key2 = ec.generate_private_key(ec.SECP256R1())
    jwks_server["jwks"] = _jwks_for(("k1", key1), ("k2", key2))
    r = client.get("/api/me", headers={"Authorization": "Bearer " + _token(key2, "k2", jwks_server["url"], user)})
    assert r.status_code == 200

    # A token with a kid the server has never published is rejected.
    key3 = ec.generate_private_key(ec.SECP256R1())
    r = client.get("/api/me", headers={"Authorization": "Bearer " + _token(key3, "k3", jwks_server["url"], user)})
    assert r.status_code == 401
    auth._jwks_client.cache_clear()
