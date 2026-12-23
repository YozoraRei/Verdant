# VERDANT — Phân tích kiến trúc và implementation chi tiết

> **Phạm vi:** mã nguồn trên nhánh main, kiểm tra ngày 23/12/2026.  
> **Mục đích:** mô tả kiến trúc đang tồn tại và đường đi dữ liệu/lệnh từ frontend đến Game Core, backend và Supabase. Đây là phân tích implementation, không phải thiết kế mục tiêu hay xác nhận production readiness.

## 1. Tổng quan hệ thống

VERDANT hiện là ứng dụng web một người chơi với ba phần:

1. **Frontend runtime:** React, TypeScript, Babylon.js, Game Core và Pyodide Worker. Mô phỏng nông trại và thực thi Game API nằm trong trình duyệt.
2. **Backend runtime:** FastAPI cung cấp API, xác minh danh tính Supabase, quản lý session Fairy trong bộ nhớ, truy xuất tài liệu và gọi Gemini.
3. **Supabase:** Google OAuth/Auth và PostgreSQL lưu trạng thái người chơi cùng script đã đăng nhập.

Backend hiện **không chạy lại mô phỏng nông trại, không nhận kết quả Run để xác minh, và không phải authoritative game server**. Game Core thực thi và xác thực lệnh trong phiên chơi client. Trạng thái client không thể được dùng làm bằng chứng đáng tin cậy cho leaderboard hoặc kết quả thi đấu chống gian lận.

~~~mermaid
flowchart TB
  Player[Player] --> React
  subgraph Browser[Browser: apps/web]
    React[React App / DOM UI]
    Scene[Babylon FarmScene]
    Hook[useDroneRuntime]
    Runtime[PythonRuntimeController]
    Worker[Module Web Worker]
    Pyodide[Pyodide / CPython]
    Scheduler[Cooperative Drone Scheduler]
    Core[GameCore + GameApiRegistry]
    State[FarmState / DroneManager / ProgressionState]
    Editor[CodeMirror + Block workspace]
    Local[localStorage / sessionStorage]
    React --> Scene
    React --> Hook
    React --> Editor
    React --> Local
    Hook --> Runtime
    Runtime <-->|Worker protocol / RPC| Worker
    Worker --> Pyodide
    Worker --> Scheduler
    Runtime --> Core
    Core --> State
    State --> Scene
  end
  subgraph Services[Backend and external services]
    API[FastAPI]
    Auth[Supabase JWT verification]
    RAG[Keyword / BM25 knowledge base]
    Gemini[Google Gemini API]
    DB[(Supabase PostgreSQL)]
    SupaAuth[Supabase Auth / Google OAuth]
    API --> Auth
    API --> RAG
    API --> Gemini
    Browser <-->|REST| API
    Browser <-->|Supabase client| SupaAuth
    Browser <-->|RLS-protected queries| DB
  end
~~~

Sơ đồ là bản đồ trách nhiệm, không hàm ý mỗi module là một microservice hoặc tiến trình deploy độc lập.

## 2. Repository và điểm vào

| Thành phần | Vị trí | Trách nhiệm |
|---|---|---|
| Root launcher | main.py | Tạo backend virtualenv, cài dependencies, chạy Vite/FastAPI hoặc build và chạy production |
| Workspace root | package.json, pnpm-workspace.yaml | Script pnpm và workspace |
| Web entry | apps/web/src/main.tsx | Tạo React root, nạp App và global CSS |
| Application shell | apps/web/src/App.tsx | Điều phối auth, player data, workspace, runtime, Fairy và nhạc |
| Runtime hook | apps/web/src/hooks/useDroneRuntime.ts | Khởi tạo Game Core, world clock, Python runtime và renderer adapter |
| Game Core | apps/web/src/game-core/ | Domain model, mô phỏng, drone, API registry và thực thi lệnh |
| Python Worker | apps/web/src/workers/python-runtime.worker.ts | Khởi tạo Pyodide, thực thi Python và gửi request Game API |
| Backend entry | backend/app/main.py | FastAPI app, middleware, routes, session store và wiring Fairy |
| Auth verification | backend/app/auth.py | Xác minh Supabase access token |
| Fairy sessions | backend/app/ai_sessions.py | Session/history in-memory, TTL, lock và giới hạn |
| Gemini | backend/app/gemini.py | System policy, gọi Gemini, retry/fallback và output guard |
| RAG | backend/app/rag/ và backend/knowledge-base/ | Tìm kiếm tài liệu VERDANT và TFWR được tuyển chọn |
| Database schema | supabase/migrations/ | Player state, scripts, RLS và triggers |

## 3. Frontend: React, workspace và 3D renderer

### 3.1 React application shell

main.tsx render App trong React.StrictMode. App.tsx là composition root cấp giao diện, không phải nơi chứa luật mô phỏng.

App quản lý màn hình vào game, editor files, workspace transform, trạng thái scene/runtime, auth và quá trình hydrate dữ liệu. FarmScene được lazy/dynamic import để Babylon không chặn render đầu tiên. useDroneRuntime tạo runtime game và cung cấp snapshot cùng Run/Step/Stop. FairyLayer và MusicPlayer chỉ hiển thị sau khi người chơi vào game.

Scene và Python runtime có thể khởi tạo song song; màn hình vào game đợi các phần bắt buộc sẵn sàng.

### 3.2 DOM workspace và editor

Workspace lập trình là lớp DOM/React nằm phía trên canvas, không phải mesh Babylon.

- CodeEditorWindow quản lý file, nội dung, kích thước, vị trí, focus và chế độ editor.
- Script editor dùng CodeMirror 6.
- Block mode lưu cấu trúc workspace riêng; editor chuyển đổi nội dung thành source để thực thi.
- editor/ cung cấp Python vocabulary, completion dựa trên registry và logic chuyển đổi editor.
- App chỉ truyền các module có thể đi tới từ import của file đang chạy, không truyền mọi file đang mở.

Workspace pan/zoom được quản lý ở app layer và đồng bộ với thao tác camera thông qua callback từ scene.

### 3.3 Babylon.js renderer

FarmScene.tsx sở hữu Babylon scene, camera, ánh sáng, tile/ground meshes và entity presentation. babylon-drone-renderer.ts là adapter chuyển effect của Game Core thành animation trực quan.

Nguyên tắc phụ thuộc:

- Game Core không import React hoặc Babylon.
- Babylon đọc snapshot từ Game Core và phản ánh thành hình ảnh.
- Renderer không quyết định lệnh hợp lệ, không trừ inventory và không sở hữu vị trí logic của drone.
- Nếu thiếu renderer/animation phù hợp, runtime có thể dùng pacing fallback; state logic vẫn do Game Core quản lý.

Mesh procedural/placeholder hiện tại không đồng nghĩa với một pipeline asset/model hoàn chỉnh.

## 4. Game Core: domain model và state ownership

### 4.1 Runtime composition

useDroneRuntime.ts tạo một runtime instance ổn định gồm:

- DroneController: vị trí và di chuyển của drone gốc.
- FarmState: tile, ground, water, entity, growth, inventory, maze, scarecrow và Dinosaur Hunt.
- ProgressionState: các node nghiên cứu đã mở.
- WorldTickController: bộ tích lũy thời gian mô phỏng.
- PythonRuntimeController: điều phối Python và nhiều drone.

Các store cung cấp snapshot/subscription cho React qua useSyncExternalStore. State domain nằm trong runtime instance và tồn tại qua nhiều lần Run.

### 4.2 FarmState

File chính: apps/web/src/game-core/farm/farm-state.ts.

FarmState là nguồn trạng thái duy nhất của mô phỏng nông trại trong client. Dữ liệu gồm grid tile (ground, water, entity), inventory, trạng thái tăng trưởng, maze/hedge/treasure, scarecrow/N-Queens và Dinosaur Hunt. FarmSnapshot được publish cho UI/renderer khi state thay đổi.

Random source được inject qua FarmOptions, mặc định là Math.random. Đây là điểm mở để kiểm soát randomness trong test, nhưng không tự động đảm bảo toàn bộ simulation deterministic.

### 4.3 Drone và nhiều drone

DroneManager quản lý drone gốc và task/drone phụ. Python handle chỉ là giao diện chương trình; vị trí và trạng thái logic do Game Core quản lý.

spawn_drone, has_finished, wait_for, num_drones làm việc qua manager. Runtime controller quản lý task/worker tương ứng, abort signal, budget và kết quả. Nhánh cooperative runtime chạy nhiều continuation/task trong một Worker; protocol cũng hỗ trợ Worker phụ ở nhánh execution khác. Không nên mô tả hệ thống đơn giản là “mỗi drone luôn có một Worker riêng”.

### 4.4 Registry và pipeline GameCore

- api/definitions.ts: tên API, nhóm, loại action/query/system, unlock, params, tick cost, handler và effect.
- api/registry.ts: đăng ký API/constant/namespace, kiểm tra tên Python, tạo metadata và Python manifest.
- api/game-core.ts: pipeline thực thi.

Một API call đi qua các bước:

1. Tra cứu API trong registry.
2. Kiểm tra điều kiện research/unlock.
3. Parse và validate số lượng/kiểu tham số.
4. Chạy validation bổ sung về target/entity/state.
5. Trừ RunBudget theo loại action/query.
6. Handler kiểm tra và commit thay đổi domain state.
7. Cộng execution ticks và thông báo commit listener.
8. Chạy animation effect nếu có, chờ timing cần thiết.
9. Trả kết quả cho Python.

State được commit trước animation. Nếu animation lỗi, API có thể trả animation_failed nhưng hành động logic đã xảy ra; không retry như thể action chưa commit.

### 4.5 Hai loại thời gian

Code tách riêng:

- **World tick:** thời gian thế giới dùng cho growth và tiến trình tự động. WorldTickController tiến theo frame; tab ẩn thì clock reset/đứng, không catch-up offline.
- **Execution tick/unit:** chi phí thực thi API và logic accounting theo Run.

Không đồng nhất thời gian game, thời gian animation và chi phí chạy code. GAME_ENGINE.md ghi nhận độ trễ Worker có thể ảnh hưởng thứ tự commit, nên simulation chưa hoàn toàn deterministic.

## 5. Python runtime và RPC bridge

### 5.1 Khởi tạo và vòng đời

Pyodide 314.0.8 chạy trong module Web Worker. runtime-lifecycle.ts gắn preload/dispose với vòng đời React và xử lý cleanup/setup mô phỏng của Strict Mode để tránh dispose nhầm Worker vừa mount lại.

PythonRuntimeController giữ runtime status, Run snapshot, worker generation, Stop/recovery và drone tasks. Runtime preload được tái sử dụng; mỗi Run tạo namespace Python mới. Interpreter có thể sống qua nhiều Run, còn FarmState/inventory/progression ở main thread nên không reset khi Run kết thúc.

### 5.2 Worker protocol

File protocol: game-core/runtime/python-runtime-protocol.ts.

Main → Worker có initialize, run, cooperative response/stop. Worker → main có ready, initialization progress/error, Game API call, cooperative call/spawn/task finished, stdout, paused, completed/stopped/error.

Worker nhận source, module phụ thuộc và Python API manifest. Worker không nhận object FarmState để sửa trực tiếp.

### 5.3 Luồng gọi Game API

1. Worker gửi tên API, args và Run/drone ID qua protocol.
2. Main thread nhận lời gọi trong PythonRuntimeController.
3. Controller gọi GameCore.call() với AbortSignal, RunBudget và DroneController tương ứng.
4. Game Core validate/commit state, publish snapshot và chờ effect/timing.
5. Controller gửi response hoặc tín hiệu Stop về Worker.
6. Python tiếp tục hoặc nhận exception tương ứng.

RPC dùng SharedArrayBuffer/Atomics cho call path đồng bộ; cooperative protocol dùng request/response có request ID. Trang phải ở secure cross-origin-isolated context và cấu hình COOP/COEP đúng.

### 5.4 Run, Step, Stop và bảo mật

- Run tạo namespace và RunBudget mới.
- Step dùng control gate để tạm dừng/tiếp tục tại các điểm hỗ trợ.
- Stop abort request đang chờ, đánh thức Atomics gate và dừng drone con.
- Nếu Worker không xác nhận Stop trong timeout, controller teardown/restart Worker và preload lại; state Game Core vẫn ở main thread.
- Import restrictions/removed builtins là guardrail, **không phải sandbox bảo mật**. Browser runtime và client state do người chơi kiểm soát; không dùng client-side execution để xác minh score cạnh tranh.

## 6. Authentication và dữ liệu người chơi

### 6.1 Browser auth

supabase-client.ts tạo Supabase client từ VITE_SUPABASE_URL và VITE_SUPABASE_PUBLISHABLE_KEY, dùng OAuth PKCE, persistent session và auto-refresh. auth/index.ts khởi tạo auth store dùng chung trước React render. useAuth() kết nối store với React.

Google OAuth đi qua Supabase Auth. Guest không cần account; guest data nằm trong localStorage trên browser hiện tại.

### 6.2 Cloud player data

player-data.ts tải/lưu inventory, unlocked_nodes và player_scripts. Dữ liệu account được hydrate trước khi cho phép vào game. State save có debounce; guest state ghi localStorage.

Script persistence được tách qua script-repo.ts và script-sync.ts; có revision/optimistic concurrency để xử lý thay đổi đồng thời. Draft cục bộ giữ nội dung chưa được database xác nhận.

### 6.3 PostgreSQL và RLS

Migration hiện có xác nhận hai bảng player_state và player_scripts, khóa ngoại tới auth.users, trigger tạo dữ liệu mặc định, timestamp/revision trigger và Row Level Security.

Policy giới hạn user authenticated đọc/ghi/xóa row có user_id = auth.uid(); quyền anon bị thu hồi. Migration block persistence bổ sung block_workspace, editor_mode, legacy_source và JSON constraints.

Frontend dùng publishable key; không đưa service-role key vào bundle. RLS là lớp bảo vệ dữ liệu, không thay thế validation gameplay ở server.

## 7. Backend FastAPI

### 7.1 App và middleware

backend/app/main.py tạo FastAPI app và cấu hình:

- Request guard và CORS allowlist.
- Request ID, structured logging và request duration.
- Rate limit tổng theo IP và giới hạn theo endpoint/user.
- Security headers, CSP, COOP/COEP.
- Static serving từ apps/web/dist nếu bản build tồn tại, kèm SPA fallback.

Root main.py là process launcher; backend/app/main.py mới là API application.

### 7.2 Authentication boundary

backend/app/auth.py xác minh Supabase access token từ Bearer header. ES256/RS256 xác minh qua JWKS cache; HS256 chỉ được chấp nhận khi cấu hình legacy secret. Algorithm được allowlist; exp/sub/aud/iss được kiểm tra. User ID lấy từ claim sub, không lấy từ request body.

Route dùng CurrentUser yêu cầu tài khoản. Các Fairy routes hiện dùng OptionalCurrentUser, cho phép guest và áp rate limit riêng. Do đó câu “mọi Fairy route đều bắt buộc Bearer token” trong backend README không khớp code hiện tại.

### 7.3 API hiện tại

| Method | Path | Mục đích | Access |
|---|---|---|---|
| GET | /api/health | Health check | Public |
| GET | /api/me | Thông tin user đã xác minh | Auth required |
| POST | /api/ai/knowledge/search | Tìm tài liệu Fairy | Guest hoặc user, rate-limited |
| POST | /api/ai/sessions | Mở Fairy session | Guest hoặc user, rate-limited |
| POST | /api/ai/sessions/{id}/messages | Gửi câu hỏi | Guest hoặc user, rate-limited |
| DELETE | /api/ai/sessions/{id} | Đóng session | Guest hoặc owner |

API Fairy không phải Game API. Hiện không có route để server chạy Python gameplay, replay lệnh, xác minh mission hoặc ghi leaderboard.

## 8. Fairy: retrieval → prompt → Gemini

### 8.1 Frontend chat

FairyLayer.tsx quản lý panel, message UI, gửi request và session ID trong component. Lịch sử hiển thị được lưu localStorage (giới hạn 100 message); đây là bản lưu UI phía browser, khác history authoritative dùng trong backend session.

Request đi qua apiFetch, tự gắn access token nếu có và xử lý refresh khi 401. Guest request không có Bearer token theo thiết kế.

### 8.2 Backend session store

ai_sessions.py giữ session trong RAM một tiến trình: owner, history, TTL và per-session asyncio lock. Session khác owner không đọc/đóng được. Một session chỉ xử lý một message tại một thời điểm; concurrent request nhận 409. History chỉ append sau model response hợp lệ. Session hết hạn theo inactivity TTL và mất khi backend restart.

Đây là single-process MVP store, chưa dùng Redis/DB session store. Không tăng Uvicorn workers/replicas nếu chưa có shared store.

### 8.3 Retrieval

Backend dùng KeywordKnowledgeBase (BM25-style keyword ranking trong process), không dùng embeddings/vector database. Nguồn index là allowlist code/tài liệu VERDANT và snapshot TFWR curated trong backend/knowledge-base/wiki/. Không index tùy tiện toàn repository, .env, player files hay live game state.

Query có thể kết hợp các user turns gần nhất và câu hỏi hiện tại. Kết quả giới hạn theo top-k/context character budget rồi truyền cho Gemini dưới dạng reference data. Retrieval có test/evaluation riêng.

### 8.4 Gemini

gemini.py chứa system policy cố định; message, history, player context và retrieved docs được đóng gói JSON data envelope, không có quyền ghi đè system policy. Fairy là text-only tutor: không chạy code, không đọc editor/file/live state và không gọi tool.

Model chain có primary và fallback theo cấu hình. Một số lỗi timeout/connection/server/rate-limit được retry bounded; lỗi permanent không retry. Có timeout theo model và deadline tổng. Output guard tìm dấu hiệu lộ prompt/secret/token và trả safe fallback khi match. Đây là defense-in-depth, không đảm bảo loại bỏ hoàn toàn prompt injection hay mọi kiểu lộ dữ liệu.

## 9. Build và deployment

### Development

python main.py kiểm tra pnpm, tạo backend/.venv nếu cần, cài backend/requirements.txt, chạy Uvicorn ở port 8000 và Vite dev server. Launcher dừng các process do nó tạo khi Ctrl+C hoặc một process thoát.

Có thể chạy hai dịch vụ riêng; VITE_API_BASE_URL và CORS_ORIGINS phải khớp.

### Production local

python main.py start --no-funnel build frontend, chuẩn bị backend dependencies rồi chạy FastAPI. Nếu apps/web/dist tồn tại, FastAPI phục vụ static frontend cùng API. Mặc định start bật Tailscale Funnel; --no-funnel tắt phần này.

Pyodide/SharedArrayBuffer cần COOP/COEP. Static host khác phải trả đúng headers cho trang, asset và Worker. Repository có ví dụ apps/web/public/_headers; vẫn cần xác minh trên hosting thực tế.

## 10. Trust boundary và giới hạn

| Ranh giới | Có thể tin | Không thể suy ra |
|---|---|---|
| Worker → Game Core | API call được Game Core validate trước commit | Worker không phải sandbox chống chủ browser |
| Game Core trong browser | State nhất quán trong runtime client hiện tại | Không chứng minh score không bị sửa bởi người chơi |
| React/Babylon | Hiển thị snapshot và nhận tương tác UI | Không phải nguồn dữ liệu gameplay độc lập |
| Supabase Auth/JWT | Danh tính account khi token hợp lệ | Không chứng minh inventory/script hợp lệ theo game rules |
| Supabase RLS | Cô lập row theo user_id | Không thay thế server-side gameplay validation |
| Fairy RAG | Trả đoạn nguồn được index và xếp hạng | Không đảm bảo tìm đủ mọi tài liệu hoặc Gemini luôn đúng |

Các giới hạn cần giữ rõ trong tài liệu sản phẩm:

- Gameplay simulation vẫn client-side; backend chưa authoritative.
- Chưa có mission evaluator/server replay/leaderboard validation trong API hiện tại.
- Fairy session in-memory và single-process.
- Pyodide import guard không phải security sandbox.
- Một số entity/visual vẫn procedural hoặc placeholder; không đồng nghĩa gameplay parity hoàn toàn.
- Randomness và thời điểm nhận API call từ Worker có thể ảnh hưởng reproducibility.
- COOP/COEP và CSP cần được kiểm tra trên hosting thực tế.

## 11. Sai lệch tài liệu phát hiện

1. docs/LAYER-ARCHITECTURE.md vẫn ghi Fairy, auth/backend persistence chưa triển khai; trong khi backend/app/main.py, FairyLayer.tsx, auth modules và migrations đã có. Cần cập nhật trạng thái, nhưng vẫn giữ kết luận server-authoritative chưa có.
2. docs/TECH-STACK.md còn ghi chưa chọn backend/database/AI; hiện đã có FastAPI, Supabase Auth/PostgreSQL và Gemini.
3. docs/GAMEPLAY.md nói Dinosaur chưa cài đặt, nhưng FarmState có DinosaurHunt, change_hat và logic di chuyển/till. Cần phân biệt logic gameplay với visual assets.
4. backend/README.md nói tất cả Fairy routes yêu cầu Bearer token; code dùng OptionalCurrentUser và hỗ trợ guest.
5. docs/PYTHON_RUNTIME.md quá ngắn so với Worker protocol, cooperative scheduler, RPC, Stop/recovery và cross-origin isolation.
6. docs/ARCHITECTURE.md mới là sơ đồ một dòng; nên liên kết tài liệu chi tiết này.
7. README mô tả kiến trúc tổng quan sát hơn các tài liệu cũ, nhưng cần liên kết tài liệu này và ghi rõ backend không xác minh gameplay.

Các điểm trên là đối chiếu source và docs; chưa phải kết quả kiểm thử runtime hay production deployment.

## 12. Bản đồ file để đọc code

| Luồng | Thứ tự đọc |
|---|---|
| Bootstrap UI | apps/web/src/main.tsx → App.tsx |
| Runtime composition | hooks/useDroneRuntime.ts → runtime/runtime-lifecycle.ts |
| Python execution | runtime/python-runtime-controller.ts → runtime/python-runtime-protocol.ts → workers/python-runtime.worker.ts |
| Game API | api/definitions.ts → api/registry.ts → api/game-core.ts |
| Simulation | farm/farm-state.ts → farm/farm-entities.ts → farm/maze.ts / farm/scarecrow.ts / farm/dinosaur.ts |
| Rendering | components/FarmScene.tsx → adapters/babylon-drone-renderer.ts |
| Auth/persistence | auth/supabase-client.ts → auth/index.ts → auth/player-data.ts → auth/script-repo.ts → migrations |
| Fairy | components/FairyLayer.tsx → auth/api.ts → backend/app/main.py → ai_sessions.py → rag/keyword_search.py → gemini.py |

---

**Quy ước:** “Đã triển khai” chỉ có nghĩa code tương ứng tồn tại trên nhánh được khảo sát; không đồng nghĩa đã kiểm thử toàn diện, đạt production readiness hoặc được xác minh trên mọi nền tảng.
