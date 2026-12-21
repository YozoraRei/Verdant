"""Small request-scoped observability helpers for Fairy API calls."""
from contextvars import ContextVar
import json
import logging
from datetime import datetime, timezone

request_id_context: ContextVar[str] = ContextVar("verdant_request_id", default="")


class _JsonFormatter(logging.Formatter):
    _standard = set(logging.makeLogRecord({}).__dict__) | {"message", "asctime"}

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "timestamp": datetime.fromtimestamp(record.created, timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "event": record.getMessage(),
        }
        for key, value in record.__dict__.items():
            if key not in self._standard and not key.startswith("_"):
                payload[key] = value
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_observability_logging() -> None:
    """Emit structured JSON logs that remain visible with the default Uvicorn config."""
    parent = logging.getLogger("verdant")
    parent.setLevel(logging.INFO)
    parent.propagate = False
    if not any(getattr(handler, "_verdant_json_handler", False) for handler in parent.handlers):
        handler = logging.StreamHandler()
        handler.setFormatter(_JsonFormatter())
        handler._verdant_json_handler = True  # type: ignore[attr-defined]
        parent.addHandler(handler)
