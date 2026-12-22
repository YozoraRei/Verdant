"""Ephemeral per-user Fairy sessions (single-process MVP)."""
from __future__ import annotations
import asyncio, os, time
from dataclasses import dataclass, field
from uuid import uuid4

@dataclass
class FairySession:
    session_id: str
    user_id: str
    created_at: float
    last_activity_at: float
    history: list[dict[str, str]] = field(default_factory=list)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    closed: bool = False

class SessionNotFound(Exception): pass
class SessionBusy(Exception): pass

class SessionStore:
    def __init__(self, ttl_seconds: int = 1800, max_history_messages: int = 20):
        self.ttl_seconds = max(1, ttl_seconds)
        self.max_history_messages = max(2, max_history_messages)
        self._sessions: dict[str, FairySession] = {}
        self._guard = asyncio.Lock()

    async def open(self, user_id: str) -> FairySession:
        now = time.monotonic()
        session = FairySession(uuid4().hex, user_id, now, now)
        async with self._guard:
            self._purge_expired(now)
            self._sessions[session.session_id] = session
        return session

    def _purge_expired(self, now: float) -> None:
        for sid in [k for k, s in self._sessions.items() if s.closed or now - s.last_activity_at >= self.ttl_seconds]:
            self._sessions.pop(sid, None)

    async def get(self, session_id: str, user_id: str) -> FairySession:
        async with self._guard:
            self._purge_expired(time.monotonic())
            session = self._sessions.get(session_id)
            if session is None or session.user_id != user_id:
                raise SessionNotFound
            return session

    async def close(self, session_id: str, user_id: str) -> None:
        session = await self.get(session_id, user_id)
        if session.lock.locked():
            raise SessionBusy
        # Acquire immediately when idle so a new message cannot start between
        # the busy check and removal from the store.
        await session.lock.acquire()
        try:
            async with self._guard:
                session.closed = True
                self._sessions.pop(session_id, None)
        finally:
            session.lock.release()

    def append_exchange(self, session: FairySession, user_message: str, assistant_message: str) -> None:
        session.history.extend([{"role":"user","content":user_message},{"role":"assistant","content":assistant_message}])
        session.history[:] = session.history[-self.max_history_messages:]
        session.last_activity_at = time.monotonic()

def get_session_settings() -> tuple[int, int]:
    return int(os.getenv("AI_SESSION_TTL","1800")), int(os.getenv("AI_SESSION_MAX_HISTORY","20"))
