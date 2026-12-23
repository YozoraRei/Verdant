# Kiến trúc VERDANT

VERDANT là ứng dụng web gồm frontend mô phỏng gameplay, backend dịch vụ và Supabase.

## Sơ đồ trách nhiệm

~~~text
React App / DOM Workspace
  ├─ FarmScene (Babylon.js renderer)
  ├─ CodeMirror / Block editor
  ├─ Auth + player data + Fairy UI
  └─ useDroneRuntime
       ├─ PythonRuntimeController
       │    └─ Module Web Worker + Pyodide
       │         └─ Cooperative Drone Scheduler
       └─ GameCore
            ├─ GameApiRegistry
            ├─ DroneManager / DroneController
            ├─ FarmState
            └─ ProgressionState

Browser ── REST ── FastAPI ── Gemini
   ├──── Supabase Auth
   └──── Supabase PostgreSQL (RLS)

FastAPI ── Supabase JWT verification
        └─ In-process Fairy sessions + keyword/BM25 retrieval
~~~

## Nguyên tắc ownership

- React quản lý giao diện, cửa sổ editor và tương tác người chơi.
- Babylon.js render snapshot và animation; không sở hữu luật gameplay.
- Pyodide Worker thực thi Python, giữ namespace theo Run và gửi Game API request qua RPC.
- Game Core ở main thread là nguồn trạng thái gameplay trong phiên client: drone, farm, inventory, progression và validation của Game API.
- Backend cung cấp API, xác minh token, Fairy và truy xuất tri thức. Backend **không** chạy/replay mô phỏng gameplay và không xác minh score theo mô hình server-authoritative.
- Supabase Auth xác thực tài khoản; PostgreSQL/RLS lưu dữ liệu người chơi đã đăng nhập.

## Tài liệu chi tiết

- [Phân tích kiến trúc và implementation chi tiết](DETAILED-ARCHITECTURE.md)
- [Kiến trúc phân lớp](LAYER-ARCHITECTURE.md)
- [Technology stack](TECH-STACK.md)
- [Game engine](GAME_ENGINE.md)
- [Python runtime](PYTHON_RUNTIME.md)
- [Game API](GAME_API.md)

Các sơ đồ mô tả ranh giới module, không khẳng định mỗi module là một dịch vụ triển khai độc lập. Code có mặt trên main không tự động đồng nghĩa đã được kiểm thử toàn diện hoặc sẵn sàng production.
