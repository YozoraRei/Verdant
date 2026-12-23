# VERDANT

**VERDANT** is a browser-based programming farm game. Write Python to control drones, automate farm work, and experiment with algorithms in an interactive 3D world.

The project combines a Python execution environment, a farm simulation, visual code editors, player data persistence, and **Fairy**, an AI programming tutor.

## Features

### Programming farm
- Explore and interact with a 3D farm rendered with Babylon.js.
- Write Python scripts to move drones and automate farming actions such as tilling, planting, watering, and harvesting.
- Work with crops, ground types, water, inventory, mazes, and research unlocks.
- Use multiple cooperative drones to split work across independent tasks.
- Track farm state and world time while scripts run.

### Python and visual scripting
- Run Python in Pyodide inside a Web Worker.
- Use the Script editor powered by CodeMirror, with Python language support and Game API completion.
- Use the visual Block editor to build programs with actions, conditions, loops, and functions.
- Run, step through, and stop scripts.
- Keep farm state between runs while each run receives a fresh Python namespace.

### Fairy AI tutor
- Ask Fairy questions about Python, programming concepts, and Verdant gameplay.
- Fairy retrieves relevant project and curated reference material before generating an answer.
- Conversation sessions are managed by the backend and can use Gemini models with fallback handling.
- Fairy is designed to explain and guide rather than execute the player's game tasks.

### Accounts and player data
- Continue as a guest or sign in with Google through Supabase Auth.
- Persist signed-in player profiles, inventory, unlocked research, and scripts through Supabase.
- Guest progress is stored locally in the current browser.
- The backend verifies Supabase access tokens for protected account endpoints.

### Audio
- Built-in music player with track selection, playback controls, volume, and loop settings.

## Technology stack

| Area | Technology |
| --- | --- |
| Frontend | React 19, TypeScript 5.9, Vite 7 |
| 3D rendering | Babylon.js 8 |
| Python editor | CodeMirror 6 |
| Python runtime | Pyodide in a Web Worker |
| Backend API | Python, FastAPI, Uvicorn |
| AI tutor | Google Gemini API |
| Knowledge retrieval | In-process keyword/BM25-style retrieval |
| Authentication and database | Supabase Auth and PostgreSQL |
| Package manager | pnpm 10 workspaces |
| Runtime requirements | Node.js 22+ and Python 3 |

## Architecture

At a high level, the application is organized into three parts:

- **Web client (apps/web)** — React interface, Babylon.js farm scene, editors, authentication client, and player experience.
- **Game Core (apps/web/src/game-core)** — farm and drone state, registered Game API, progression, world ticks, and script execution coordination.
- **Backend (backend)** — FastAPI endpoints, Supabase token verification, Fairy sessions, Gemini integration, and knowledge retrieval.

Python runs in a dedicated Web Worker. Game API calls are sent through an RPC bridge to the Game Core, which owns and validates the client-side farm state. The backend provides account and AI services; it does not make the browser game simulation server-authoritative.

## Getting started

### Prerequisites

- Node.js **22 or newer**
- pnpm **10**
- Python **3**
- A modern browser with WebGL and support for cross-origin isolation features required by the Python runtime

### 1. Install dependencies

From the repository root:

\`\`\`bash
pnpm install
\`\`\`

### 2. Configure environment variables

Create the local environment files from the examples:

**Frontend**

\`\`\`bash
cp apps/web/.env.example apps/web/.env.local
\`\`\`

Set the Supabase project URL and publishable key if you want Google sign-in and cloud player data. When running the Vite frontend and FastAPI backend on separate local ports, set:

\`\`\`dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000
\`\`\`

**Backend**

\`\`\`bash
cp backend/.env.example backend/.env
\`\`\`

Set at least the following values for the corresponding services:

- **GEMINI_API_KEY** — required for Fairy to generate AI responses.
- **SUPABASE_URL** — required for backend verification of Supabase access tokens.
- **SUPABASE_JWT_SECRET** — only for legacy Supabase projects using HS256 JWT signing. Leave empty when the project uses asymmetric signing keys.
- **CORS_ORIGINS** — include the exact frontend origin when using separate development servers, for example http://localhost:5173.

Only public Supabase values belong in the frontend environment. Keep Gemini credentials, JWT secrets, and any service-role credentials on the backend; never commit real environment files.

### 3. Start the development application

The root launcher starts the FastAPI backend and Vite development server:

\`\`\`bash
python main.py
\`\`\`

On Windows, you can also use:

\`\`\`powershell
py main.py
\`\`\`

Open the Vite URL printed in the terminal (normally http://localhost:5173). Stop the services with Ctrl+C.

The launcher creates backend/.venv and installs backend requirements when needed. If you prefer to run services separately, start FastAPI with:

\`\`\`bash
python -m venv backend/.venv
# Activate the virtual environment, then:
pip install -r backend/requirements.txt
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
\`\`\`

In another terminal, run:

\`\`\`bash
pnpm dev
\`\`\`

When using separate servers, make sure VITE_API_BASE_URL and CORS_ORIGINS match the local addresses.

## Useful commands

Run these from the repository root:

| Command | Description |
| --- | --- |
| pnpm dev | Start the web development server |
| pnpm build | Type-check and build the web application |
| pnpm preview | Preview the production frontend build |
| pnpm typecheck | Run TypeScript checks |
| pnpm lint | Run ESLint |
| pnpm test | Run frontend tests |
| python -m pytest backend/tests | Run backend tests |

To build and run the production app locally through the backend:

\`\`\`bash
python main.py build
python main.py start --no-funnel
\`\`\`

The backend serves the built frontend when apps/web/dist exists. The launcher's default start mode also attempts to start a Tailscale Funnel; use --no-funnel for local-only use.

## Repository structure

\`\`\`text
.
├── apps/
│   └── web/
│       ├── public/              # Static assets, models, audio
│       └── src/
│           ├── adapters/        # Rendering adapters
│           ├── auth/            # Supabase authentication and player data
│           ├── components/      # Farm, editor, inventory, Fairy, audio UI
│           ├── config/          # Frontend configuration
│           ├── editor/          # Script and Block editor logic
│           ├── game-core/
│           │   ├── api/         # Game API registry and execution
│           │   ├── drone/       # Drone control and state
│           │   ├── farm/        # Farm simulation and entities
│           │   ├── progression/ # Research and unlock state
│           │   └── runtime/     # Python runtime and scheduling
│           ├── hooks/
│           └── workers/         # Pyodide worker
├── backend/
│   ├── app/                     # FastAPI, auth, Fairy, RAG
│   ├── knowledge-base/          # Curated Fairy reference material
│   └── tests/
├── docs/                        # Project and technical documentation
├── supabase/
│   ├── migrations/
│   └── tests/
├── main.py                      # Development and production launcher
├── package.json
└── pnpm-workspace.yaml
\`\`\`

## Documentation

More detailed technical documentation is available in [docs/](docs/README.md):

- [Architecture](docs/ARCHITECTURE.md)
- [Gameplay](docs/GAMEPLAY.md)
- [Game engine](docs/GAME_ENGINE.md)
- [Game API reference](docs/GAME_API.md)
- [Python runtime](docs/PYTHON_RUNTIME.md)
- [Multiple drones](docs/MULTIPLE_DRONE.md)
- [N-Queens and scarecrow mechanic](docs/N_QUEENS.md)
- [Google sign-in and Supabase setup](docs/AUTH-SETUP.md)
- [Backend and Fairy API](backend/README.md)

## Notes

- The farm simulation and Game Core run in the browser. They are not a server-authoritative multiplayer or competitive scoring system.
- Fairy session history is held in backend process memory and expires after inactivity; restarting the backend clears active sessions. Run a single backend process unless shared session storage is introduced.
- The Python runtime requires the cross-origin isolation headers configured by the web app. If you deploy behind a proxy or static host, preserve the required COOP/COEP headers.
- Configure external services and environment variables before expecting Google sign-in, cloud persistence, or AI responses to work.

---

Made with VERDANT.
