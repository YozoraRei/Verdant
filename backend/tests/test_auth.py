import time
import uuid

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app import auth
from app.main import app

SUPABASE_URL = "https://example-project.supabase.co"
ISSUER = f"{SUPABASE_URL}/auth/v1"
USER_ID = str(uuid.uuid4())
LEGACY_SECRET = "legacy-test-secret-with-enough-length-32bytes!!"

_KEY = ec.generate_private_key(ec.SECP256R1())
_OTHER_KEY = ec.generate_private_key(ec.SECP256R1())


class _FakeSigningKey:
    def __init__(self, key):
        self.key = key


class _FakeJwksClient:
    """Stands in for the network JWKS fetch: serves the public half of _KEY."""

    def get_signing_key_from_jwt(self, token):
        return _FakeSigningKey(_KEY.public_key())


def make_token(*, key=_KEY, alg="ES256", **overrides):
    now = int(time.time())
    claims = {"sub": USER_ID, "aud": "authenticated", "iss": ISSUER, "iat": now, "exp": now + 3600,
              "role": "authenticated", "email": "player@example.com"}
    claims.update(overrides)
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, key, algorithm=alg, headers={"kid": "test-key"})


@pytest.fixture(autouse=True)
def configured(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", SUPABASE_URL)
    monkeypatch.delenv("SUPABASE_JWT_SECRET", raising=False)
    monkeypatch.delenv("SUPABASE_JWT_AUDIENCE", raising=False)
    monkeypatch.setattr(auth, "_jwks_client", lambda url: _FakeJwksClient())


@pytest.fixture
def client():
    return TestClient(app)


def get_me(client, token=None, scheme="Bearer"):
    headers = {"Authorization": f"{scheme} {token}"} if token is not None else {}
    return client.get("/api/me", headers=headers)


def test_health_stays_public(client):
    assert client.get("/api/health").status_code == 200


def test_missing_token_is_401(client):
    r = get_me(client)
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"


def test_garbage_token_is_401(client):
    assert get_me(client, "not-a-jwt").status_code == 401


def test_wrong_scheme_is_401(client):
    assert get_me(client, make_token(), scheme="Basic").status_code == 401


def test_valid_token_identifies_user_from_sub(client):
    r = get_me(client, make_token())
    assert r.status_code == 200
    assert r.json() == {"id": USER_ID, "email": "player@example.com", "role": "authenticated"}


def test_user_id_in_request_is_never_trusted(client):
    r = client.get("/api/me", params={"id": str(uuid.uuid4()), "user_id": "x"},
                   headers={"Authorization": f"Bearer {make_token()}", "X-User-Id": "someone-else"})
    assert r.status_code == 200 and r.json()["id"] == USER_ID


def test_expired_token_is_401(client):
    r = get_me(client, make_token(exp=int(time.time()) - 600))
    assert r.status_code == 401 and "expired" in r.json()["detail"].lower()


def test_wrong_audience_is_401(client):
    assert get_me(client, make_token(aud="something-else")).status_code == 401


def test_wrong_issuer_is_401(client):
    assert get_me(client, make_token(iss="https://evil.example.com/auth/v1")).status_code == 401


def test_anon_style_token_without_sub_is_401(client):
    # The public anon key is a JWT too; it has role=anon and no user subject.
    assert get_me(client, make_token(sub=None, role="anon", aud="authenticated")).status_code == 401


def test_non_uuid_subject_is_401(client):
    assert get_me(client, make_token(sub="not-a-uuid")).status_code == 401


def test_token_signed_by_another_key_is_401(client):
    assert get_me(client, make_token(key=_OTHER_KEY)).status_code == 401


def test_tampered_payload_is_401(client):
    head, _, sig = make_token().split(".")
    forged = jwt.utils.base64url_encode(b'{"sub":"%s","aud":"authenticated","iss":"%s","exp":9999999999}' % (str(uuid.uuid4()).encode(), ISSUER.encode())).decode()
    assert get_me(client, f"{head}.{forged}.{sig}").status_code == 401


def test_alg_none_is_401(client):
    token = jwt.encode({"sub": USER_ID, "aud": "authenticated", "iss": ISSUER, "exp": int(time.time()) + 600}, None, algorithm="none")
    assert get_me(client, token).status_code == 401


def test_hs256_rejected_when_no_shared_secret_configured(client):
    token = jwt.encode({"sub": USER_ID, "aud": "authenticated", "iss": ISSUER, "exp": int(time.time()) + 600}, "anything" * 5, algorithm="HS256")
    assert get_me(client, token).status_code == 401


def test_algorithm_confusion_with_public_key_as_hmac_secret_is_401(client, monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", LEGACY_SECRET)
    public_pem = _KEY.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    # PyJWT refuses to HMAC-sign with a PEM key (its own guard); build the forgery by hand to prove the server rejects it.
    import base64, hashlib, hmac, json
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
    signing_input = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()) + "." + b64(json.dumps(
        {"sub": USER_ID, "aud": "authenticated", "iss": ISSUER, "exp": int(time.time()) + 600}).encode())
    sig = b64(hmac.new(public_pem, signing_input.encode(), hashlib.sha256).digest())
    assert get_me(client, f"{signing_input}.{sig}").status_code == 401


def test_legacy_hs256_accepted_only_with_configured_secret(client, monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", LEGACY_SECRET)
    ok = make_token(key=LEGACY_SECRET, alg="HS256")
    bad = make_token(key="a-different-secret-that-is-long-enough-123456", alg="HS256")
    assert get_me(client, ok).status_code == 200
    assert get_me(client, bad).status_code == 401


def test_server_without_supabase_config_fails_closed(client, monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    assert get_me(client, make_token()).status_code == 503
    assert client.get("/api/health").status_code == 200


def test_jwks_fetch_failure_is_503_not_500(client, monkeypatch):
    class Broken:
        def get_signing_key_from_jwt(self, token):
            raise jwt.PyJWKClientConnectionError("down")
    monkeypatch.setattr(auth, "_jwks_client", lambda url: Broken())
    assert get_me(client, make_token()).status_code == 503


def test_cross_origin_isolation_headers_preserved(client):
    r = client.get("/api/health")
    assert r.headers["cross-origin-opener-policy"] == "same-origin"
    assert r.headers["cross-origin-embedder-policy"] == "require-corp"
    assert get_me(client).headers["cross-origin-embedder-policy"] == "require-corp"
