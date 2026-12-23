# VERDANT — Technology Stack

> Ghi nhận công nghệ có trong nhánh main; sự tồn tại của code không đồng nghĩa production readiness.

## Stack hiện tại

| Khu vực | Công nghệ | Trách nhiệm |
|---|---|---|
| Web tooling | Vite 7 | Dev server và bundling |
| UI | React 19 | Application shell và DOM UI |
| Language | TypeScript 5.9 | Frontend/domain implementation |
| 3D | Babylon.js 8 | Farm scene, camera, meshes, materials, lighting |
| Editor | CodeMirror 6 | Python editing và completion |
| Python | Pyodide 314.0.8 | CPython/WebAssembly trong module Worker |
| Package manager | pnpm 10 workspaces | Workspace và scripts |
| Runtime | Node.js 22+, Python 3 | Toolchain/launcher |
| Backend | FastAPI + Uvicorn | REST API, auth boundary, Fairy |
| AI | Google Gemini API | Fairy response generation |
| Retrieval | In-process keyword/BM25-style ranker | Fairy knowledge retrieval |
| Auth/Database | Supabase Auth + PostgreSQL | Google OAuth và player persistence |
| Game domain | TypeScript Game Core | Farm, drone, inventory, progression, API validation |

## Kiến trúc ứng dụng

~~~text
apps/web/
  src/
    App.tsx
    auth/          # Supabase auth, player data, script sync
    adapters/      # Babylon renderer adapters
    components/    # FarmScene, editors, inventory, Fairy, audio
    editor/         # Script/Block editor logic
    game-core/
      api/          # API definitions, registry, execution
      drone/
      farm/
      progression/
      runtime/      # Python controller, protocol, lifecycle
    hooks/
    workers/        # Pyodide Worker

backend/
  app/              # FastAPI, auth, sessions, Gemini, RAG
  knowledge-base/   # Curated knowledge and evaluation data
  tests/

supabase/
  migrations/
  tests/
docs/
main.py
package.json
pnpm-workspace.yaml
~~~

## Ranh giới runtime

- React điều phối UI; Babylon render scene và visual effects.
- Game Core là domain state owner trong browser.
- Pyodide Worker thực thi Python và gọi Game Core qua RPC; Worker không trực tiếp sở hữu FarmState.
- FastAPI phục vụ backend endpoints, xác minh Supabase JWT, Fairy session/retrieval và Gemini integration.
- Supabase Auth/PostgreSQL lưu danh tính và dữ liệu người chơi đã đăng nhập, có RLS.

Backend hiện **không phải authoritative game server**: không mô phỏng/replay gameplay, không xác minh mission hoặc leaderboard score. Fairy sessions lưu in-memory theo tiến trình; retrieval là keyword/BM25-style, không phải vector database.

## Chất lượng và lệnh

Các lệnh gốc được định nghĩa trong package scripts/root launcher; kiểm tra package.json trước khi sử dụng. Backend tests nằm trong backend/tests và chạy bằng pytest theo hướng dẫn backend README. Không suy diễn trạng thái test chỉ từ việc có test command hoặc test folder.

## Giới hạn và quyết định chưa có

- Server-authoritative simulation/replay và score validation chưa được triển khai.
- Fairy session store chưa phải shared store cho multi-worker/replica.
- Pyodide guardrails không phải security sandbox.
- COOP/COEP phải được xác minh trên môi trường deploy thực tế.
- Art pipeline và visual fidelity cho toàn bộ entity chưa hoàn chỉnh.

Chi tiết implementation: [DETAILED-ARCHITECTURE.md](DETAILED-ARCHITECTURE.md).
