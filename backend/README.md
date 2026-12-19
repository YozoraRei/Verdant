# VERDANT backend (Windows)

Minimal FastAPI service for the network foundation. This stage intentionally contains only a health endpoint; authentication will be added in the next scoped stage.

## Requirements

- Windows 10/11
- Python 3.11 or newer

## Run locally

Open PowerShell at the repository root:

```powershell
py -3 -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\requirements.txt
Copy-Item backend\.env.example backend\.env
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
```

Verify on the server PC: `http://127.0.0.1:8000/api/health`.

From another device on the same home network, open `http://<WINDOWS-LAN-IP>:8000/api/health`.

If Windows Firewall prompts, allow Python/Uvicorn on **Private networks only** for the LAN test. Do not expose port 8000 directly to the Internet and do not create a router port-forward for it.

## LAN frontend access

The Vite dev server listens on `0.0.0.0` so another device on the LAN can reach it. Set `CORS_ORIGINS` in `backend/.env` to include the exact frontend origin used by that device, for example `http://192.168.1.20:5173`.

## Internet access

Internet publishing is deliberately not enabled by this scaffold. Before configuring the router, confirm the router's WAN IPv4 address is a real public IPv4 address and not in a CGNAT/private range. The later HTTPS setup should publish only ports 80/443 through a reverse proxy; keep FastAPI on localhost/private access and never publish the development Vite server or port 8000 directly.
