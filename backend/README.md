# VERDANT backend (Windows)

Minimal FastAPI service for the network foundation. Public: `GET /api/health`. Protected (Supabase access token required): `GET /api/me`. See [docs/AUTH-SETUP.md](../docs/AUTH-SETUP.md) for the Supabase / Google configuration and the `SUPABASE_*` variables in `backend/.env`.

Fairy's Gemini integration is available in `app/gemini.py`. It reads `GEMINI_API_KEY`, `GEMINI_SYSTEM_PROMPT`, `GEMINI_MODEL`, and `GEMINI_FALLBACK_MODEL` from the backend environment. The primary model is attempted first; the fallback is attempted only if the primary request fails. Conversation history and RAG retrieval are not part of this module yet.

## Requirements

- Windows 10/11
- Python 3.11 or newer

## Run locally

Open PowerShell at the repository root:

```powershell
py -3 -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\requirements.txt   # use requirements-dev.txt to also run the tests: python -m pytest backend\tests
Copy-Item backend\.env.example backend\.env   # then set SUPABASE_URL and GEMINI_API_KEY
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
```

Verify on the server PC: `http://127.0.0.1:8000/api/health`.

From another device on the same home network, open `http://<WINDOWS-LAN-IP>:8000/api/health`.

If Windows Firewall prompts, allow Python/Uvicorn on **Private networks only** for the LAN test. Do not expose port 8000 directly to the Internet and do not create a router port-forward for it.

## LAN frontend access

The Vite dev server listens on `0.0.0.0` so another device on the LAN can reach it. Set `CORS_ORIGINS` in `backend/.env` to include the exact frontend origin used by that device, for example `http://192.168.1.20:5173`.

## Internet access

Internet publishing is deliberately not enabled by this scaffold. Before configuring the router, confirm the router's WAN IPv4 address is a real public IPv4 address and not in a CGNAT/private range. The later HTTPS setup should publish only ports 80/443 through a reverse proxy; keep FastAPI on localhost/private access and never publish the development Vite server or port 8000 directly.
