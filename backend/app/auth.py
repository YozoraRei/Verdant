"""Supabase Auth integration for FastAPI.

The browser signs in with Supabase and sends its access token as ``Authorization: Bearer <token>``.
This module verifies that token locally (no call to Supabase per request) and exposes the user identity
to protected endpoints. The user id always comes from the verified ``sub`` claim, never from a request body.

Verification
  * Asymmetric signing keys (current Supabase default): ES256 / RS256 verified against the project's public
    JWKS at ``<SUPABASE_URL>/auth/v1/.well-known/jwks.json`` (cached, rotated automatically).
  * Legacy shared secret: HS256 is accepted only if ``SUPABASE_JWT_SECRET`` is set (older projects).
  * The algorithm is chosen from an allow-list, never trusted from the token alone, so ``alg: none`` and
    algorithm-confusion tokens are rejected.
  * ``exp``, ``sub``, ``aud`` and ``iss`` are required; audience must be ``authenticated`` (so the public
    anon key, which is also a JWT, is not accepted as a user).
"""

from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

ASYMMETRIC_ALGORITHMS = ("ES256", "RS256")
SHARED_SECRET_ALGORITHMS = ("HS256",)

_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthSettings:
    supabase_url: str
    jwt_secret: str | None
    audience: str

    @property
    def issuer(self) -> str:
        return f"{self.supabase_url}/auth/v1"

    @property
    def jwks_url(self) -> str:
        return f"{self.issuer}/.well-known/jwks.json"


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    email: str | None
    role: str


def load_auth_settings() -> AuthSettings | None:
    """Read configuration from the environment. Returns None when Supabase is not configured."""
    url = (os.getenv("SUPABASE_URL") or "").strip().rstrip("/")
    if not url:
        return None
    return AuthSettings(
        supabase_url=url,
        jwt_secret=(os.getenv("SUPABASE_JWT_SECRET") or "").strip() or None,
        audience=(os.getenv("SUPABASE_JWT_AUDIENCE") or "authenticated").strip(),
    )


@lru_cache(maxsize=4)
def _jwks_client(jwks_url: str) -> jwt.PyJWKClient:
    # PyJWKClient caches the key set and refetches when it sees an unknown key id (key rotation).
    return jwt.PyJWKClient(jwks_url, cache_jwk_set=True, lifespan=600, timeout=5)


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def verify_access_token(token: str, settings: AuthSettings) -> dict[str, Any]:
    """Return the verified claims, or raise jwt.PyJWTError."""
    header = jwt.get_unverified_header(token)
    algorithm = header.get("alg")

    if algorithm in ASYMMETRIC_ALGORITHMS:
        key: Any = _jwks_client(settings.jwks_url).get_signing_key_from_jwt(token).key
        allowed: tuple[str, ...] = ASYMMETRIC_ALGORITHMS
    elif algorithm in SHARED_SECRET_ALGORITHMS and settings.jwt_secret:
        key = settings.jwt_secret
        allowed = SHARED_SECRET_ALGORITHMS
    else:
        raise jwt.InvalidAlgorithmError(f"Unsupported or disabled token algorithm: {algorithm!r}")

    return jwt.decode(
        token,
        key,
        algorithms=list(allowed),
        audience=settings.audience,
        issuer=settings.issuer,
        options={"require": ["exp", "sub", "aud", "iss"]},
        leeway=10,
    )


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> AuthenticatedUser:
    """FastAPI dependency: 401 unless the request carries a valid, unexpired Supabase access token."""
    settings = load_auth_settings()
    if settings is None:
        # Fail closed: a server without auth configuration must never accept anyone.
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Authentication is not configured on the server.")
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _unauthorized("Missing bearer token.")

    try:
        claims = verify_access_token(credentials.credentials, settings)
    except jwt.ExpiredSignatureError:
        raise _unauthorized("Token has expired.") from None
    except jwt.PyJWKClientConnectionError:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Could not fetch signing keys from Supabase.") from None
    except jwt.PyJWTError:
        raise _unauthorized("Invalid token.") from None

    try:
        user_id = str(uuid.UUID(str(claims["sub"])))
    except ValueError:
        raise _unauthorized("Invalid token subject.") from None

    return AuthenticatedUser(id=user_id, email=claims.get("email"), role=str(claims.get("role", "")))


def get_optional_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> AuthenticatedUser | None:
    """Return an authenticated user when a valid bearer token is present; otherwise allow guest access."""
    if credentials is None:
        return None
    return get_current_user(credentials)


CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]
OptionalCurrentUser = Annotated[AuthenticatedUser | None, Depends(get_optional_current_user)]
