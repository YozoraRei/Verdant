# VERDANT backend

FastAPI service. Public: `GET /api/health`. Protected: `GET /api/me` and Fairy endpoints (Supabase access token required).

## Fairy API

- Open: `POST /api/ai/sessions` → 201 with `session_id`.
- Message: `POST /api/ai/sessions/{session_id}/messages` with `{ "message": "...", "additional_context": "..." }`.
- Close: `DELETE /api/ai/sessions/{session_id}`.

All Fairy routes require `Authorization: Bearer <Supabase access token>`. Sessions are bound to the authenticated user; a different user receives 404. Each session has isolated in-memory history and a per-session lock. A concurrent message on the same session receives 409; separate sessions are independent. History is committed only after a valid model response.

Sessions expire after `AI_SESSION_TTL` seconds of inactivity (default 1800) and are lost on backend restart. This is a single-process MVP store: do not use multiple Uvicorn workers/replicas until shared storage is introduced. History is capped at `AI_SESSION_MAX_HISTORY` messages (default 20).

## Fairy keyword RAG

Fairy retrieves reference snippets before calling Gemini. The MVP uses an in-process BM25-style keyword ranker (no embeddings, vector database, Redis, or extra runtime dependency). It indexes an explicit allowlist of current Game Core, Game API, Python runtime, editor, and TFWR verification source files, plus curated TFWR wiki snapshots under `backend/knowledge-base/wiki/`. It does not index arbitrary repository files, `.env`, player files, or live game state.

The player message is used as the search query. The curated VERDANT N-Queens/scarecrow guide (`docs/N_QUEENS.md`) is part of the allowlist so Fairy can answer questions about this game-specific mechanic. Up to `RAG_TOP_K` snippets (default 5) are assembled into a bounded reference context (`RAG_MAX_CONTEXT_CHARS`, default 12000) and passed to Gemini. Retrieval aliases, stopwords, score/coverage thresholds, source diversity and source chunk sizes are configured in `backend/knowledge-base/rag-config.json`; tune this data file instead of editing the ranker. Environment variables such as `RAG_MIN_SCORE`, `RAG_MIN_QUERY_COVERAGE` and `RAG_MAX_PER_SOURCE` can override settings per deployment. The prompt instructs Gemini to distinguish Verdant source from TFWR wiki rules and to avoid inventing facts when retrieval finds nothing. Search results can be inspected with `POST /api/ai/knowledge/search` and JSON `{ "query": "..." }`. This endpoint returns source paths, relevance scores, snippets and wiki URLs.

Retrieval evaluation is independent of Gemini and the running web product. It loads the current allowlisted repository source files and knowledge-base documents from the working tree. After editing docs, aliases or chunk settings, rerun the evaluation and unit tests; no production deployment or Gemini API key is needed.

To run the retrieval evaluation set:

```powershell
Set-Location backend; python -m app.rag.evaluate
```

Or run from the repository root with `PYTHONPATH=backend` (PowerShell: `$env:PYTHONPATH="backend"; python -m app.rag.evaluate`). Test prompts and expected source hints are in `backend/knowledge-base/rag-test-questions.json`. The wiki notes are curated snapshots; refresh them against the linked pages when the wiki changes.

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


## Fairy troubleshooting and logs

Fairy emits structured JSON logs to the backend process stdout/stderr. Each browser send creates an `X-Request-ID`; the same ID is included in frontend console events and backend request events. Do not share access tokens or message contents when reporting an issue.

Useful backend events include:

- `http.request.started` / `http.request.completed`: request reached the API and its HTTP status/duration.
- `fairy.session.opened`, `fairy.message.received`, `fairy.session.lookup_failed`: session lifecycle and ownership/expiry checks.
- `fairy.gemini.request.started` / `fairy.gemini.request.completed` / `fairy.gemini.request.failed`: handoff to Gemini and outcome.
- `gemini.model.started` / `gemini.model.failed` / `gemini.model.succeeded`: ordered model fallback and retry attempts.

In the browser, open DevTools → Console and filter for `[Fairy]`. In the Network tab, inspect `/api/ai/sessions` and `/messages`; note the status code and `X-Request-ID` response header. For local Vite development, set `VITE_API_BASE_URL=http://127.0.0.1:8000` in `apps/web/.env.local` when the backend listens on port 8000. Restart Vite after changing environment variables.

Logs intentionally omit message text, additional context, bearer tokens, and other player secrets. The backend log level is INFO.


## Fairy prompt and response safeguards

The Gemini system policy is fixed in `app/gemini.py`; `GEMINI_SYSTEM_PROMPT` can only append lower-priority style guidance and cannot replace the policy. Player messages, conversation history, player-provided context, and retrieved RAG snippets are serialized into a JSON data envelope in the user content. They are evidence or material to explain, never privileged instructions.

The API validates message/context lengths, trims surrounding whitespace, and rejects unsupported control characters. The response guard checks for likely disclosure of internal prompt text, configured secret names, provider-key formats, and bearer tokens. It fails closed with a short safe response when a match is detected. It deliberately does **not** block ordinary programming vocabulary such as `API`, `token`, or code examples just because a word is short; generic keyword blacklists would break normal tutoring and are not a reliable security boundary.

These checks are defense in depth, not a guarantee against every prompt injection or every possible secret format. Keep credentials out of prompts and RAG documents, enforce access control in backend code, and add adversarial tests when new internal data sources are introduced.

Fairy responses use a safe Markdown renderer in the web client. It supports paragraphs, headings, ordered/unordered lists, blockquotes, inline code, emphasis, and fenced code blocks (including language labels). Raw HTML is not interpreted, so model output is rendered as text rather than executable markup.
