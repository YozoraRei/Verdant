# VERDANT backend

FastAPI service. Public: `GET /api/health`. Protected: `GET /api/me` and Fairy endpoints (Supabase access token required).

## Fairy API

- Open: `POST /api/ai/sessions` → 201 with `session_id`.
- Message: `POST /api/ai/sessions/{session_id}/messages` with `{ "message": "...", "additional_context": "..." }`.
- Close: `DELETE /api/ai/sessions/{session_id}`.

All Fairy routes require `Authorization: Bearer <Supabase access token>`. Sessions are bound to the authenticated user; a different user receives 404. Each session has isolated in-memory history and a per-session lock. A concurrent message on the same session receives 409; separate sessions are independent. History is committed only after a valid model response.

Sessions expire after `AI_SESSION_TTL` seconds of inactivity (default 1800) and are lost on backend restart. This is a single-process MVP store: do not use multiple Uvicorn workers/replicas until shared storage is introduced. History is capped at `AI_SESSION_MAX_HISTORY` messages (default 20).

## Gemini resilience

`GEMINI_MODEL` is primary; `GEMINI_FALLBACK_MODELS` is an ordered, comma-separated list of distinct fallbacks. Legacy `GEMINI_FALLBACK_MODEL` is used only if the plural setting is empty. Transient timeout, connection, server and rate-limit errors may be retried once per model with bounded exponential backoff; then the next model is tried. Daily quota is not retried on that model. Invalid request/auth/permission errors are not retried. Error classification is best-effort because provider quota messages vary.

Per-model timeout defaults to 20 seconds; total generation deadline defaults to 45 seconds. If all models fail, API returns structured 503 with request ID and retryability; failed turns are not appended to history. A network timeout cannot guarantee exactly-once billing because Google may have processed the request before the connection failed.

## Run and test (Windows)

```powershell
py -3 -m venv backend\\.venv
.\\backend\\.venv\\Scripts\\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\\requirements-dev.txt
Copy-Item backend\\.env.example backend\\.env
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
python -m pytest backend/tests
```
