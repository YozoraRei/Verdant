"""Small request-scoped observability helpers for Fairy API calls."""
from contextvars import ContextVar

request_id_context: ContextVar[str] = ContextVar("verdant_request_id", default="")
