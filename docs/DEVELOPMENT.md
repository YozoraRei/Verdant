# Phát triển

## Lệnh thường dùng

Chạy tại repository root:

~~~sh
pnpm install
pnpm dev
pnpm typecheck
pnpm lint
pnpm build
python -m pytest backend/tests
~~~

Kiểm tra scripts thực tế trong root package.json và apps/web/package.json trước khi giả định có lệnh test frontend. Không ghi nhận build/test pass nếu chưa chạy trên commit cần đánh giá.

## Các nguyên tắc implementation

- Game Core giữ độc lập với React và Babylon.js.
- FarmState/Game Core sở hữu gameplay state trong browser; renderer chỉ phản ánh snapshot/effect.
- Python chạy trong Pyodide Web Worker và gọi Game API qua RPC.
- Backend FastAPI xử lý auth verification, Fairy sessions/retrieval và API; không chạy lại mô phỏng gameplay.
- Supabase Auth/PostgreSQL lưu danh tính và player data theo RLS.
- SharedArrayBuffer yêu cầu secure cross-origin isolation và COOP/COEP headers.

## Những điểm cần xác minh khi phát triển

- Browser QA trên Chrome/Edge và các browser mục tiêu.
- COOP/COEP/CSP trên đúng môi trường hosting.
- Run/Step/Stop, Worker recovery và nhiều drone.
- Đồng bộ snapshot giữa Game Core và Babylon renderer.
- Guest/local persistence và signed-in cloud persistence.
- Fairy retrieval/session ownership và Gemini fallback.
- TFWR parity chỉ với những cơ chế đã được kiểm chứng.

Dinosaur Hunt và scarecrow/N-Queens đã có logic gameplay trong Game Core. Không nên tiếp tục ghi “chưa có Dinosaur”; cần tách trạng thái logic khỏi mức độ hoàn thiện visual assets.

Xem DETAILED-ARCHITECTURE.md, PYTHON_RUNTIME.md và backend README để biết luồng implementation.
