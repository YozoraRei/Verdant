"""In-process abuse limits for the single-process API. State resets on restart and is not shared between workers."""
from __future__ import annotations

import os
import time
from collections import deque

from starlette.responses import JSONResponse

MAX_BODY_BYTES = 256 * 1024
_MAX_KEYS = 10_000


def setting(name: str, default: int) -> int:
    try:
        return max(1, int(os.getenv(name, "") or default))
    except ValueError:
        return default


class SlidingWindow:
    def __init__(self) -> None:
        self._hits: dict[str, tuple[float, deque[float]]] = {}

    def _bucket(self, key: str, window: float, now: float) -> deque[float]:
        if len(self._hits) >= _MAX_KEYS:
            self._hits = {k: (w, q) for k, (w, q) in self._hits.items() if q and q[-1] > now - w}
        bucket = self._hits.setdefault(key, (window, deque()))[1]
        while bucket and bucket[0] <= now - window:
            bucket.popleft()
        return bucket

    def retry_after(self, key: str, limit: int, window: float) -> int | None:
        """Seconds to wait if the key is full, else None. Does not record a hit."""
        now = time.monotonic()
        bucket = self._bucket(key, window, now)
        return max(1, int(bucket[0] + window - now) + 1) if len(bucket) >= limit else None

    def add(self, key: str, window: float) -> None:
        now = time.monotonic()
        self._bucket(key, window, now).append(now)

    def check(self, *rules: tuple[str, int, float]) -> int | None:
        """All rules must pass; hits are recorded only when they do, so rejected requests do not use quota."""
        waits = [w for key, limit, window in rules if (w := self.retry_after(key, limit, window)) is not None]
        if waits:
            return max(waits)
        for key, _, window in rules:
            self.add(key, window)
        return None


class RequestGuard:
    """Pure ASGI: rejects oversized or non-JSON request bodies before anything parses them."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in {"POST", "PUT", "PATCH", "DELETE"}:
            return await self.app(scope, receive, send)
        headers = {k.lower(): v for k, v in scope["headers"]}
        body = bytearray()
        more = True
        while more:
            message = await receive()
            if message["type"] != "http.request":
                return
            body += message.get("body", b"")
            more = message.get("more_body", False)
            if len(body) > MAX_BODY_BYTES:
                return await JSONResponse({"detail": "Request body is too large."}, 413)(scope, receive, send)
        media = headers.get(b"content-type", b"").split(b";")[0].strip().lower()
        if body and media != b"application/json":
            return await JSONResponse({"detail": "Content-Type must be application/json."}, 415)(scope, receive, send)
        sent = False

        async def replay():
            nonlocal sent
            if sent:
                return await receive()
            sent = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, replay, send)
