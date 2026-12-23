# VERDANT — Roadmap & Milestone Plan

> Cập nhật trạng thái implementation: 23/12/2026. Đây là roadmap sản phẩm; code có mặt không đồng nghĩa production readiness.

## Hướng phát triển

1. Hoàn thiện và ổn định gameplay core.
2. Hoàn thiện progression/research và economy.
3. Mở rộng Fairy từ tutor nền tảng thành hướng dẫn học tập theo ngữ cảnh.
4. Củng cố persistence, security và vận hành backend.
5. Hoàn thiện visual assets và UI polish.
6. Thiết lập quality gates và release process.

## Baseline đã có trên main

### Frontend và runtime — nền tảng đã triển khai

- Vite 7, React 19, TypeScript 5.9, pnpm 10.
- Babylon.js 8 FarmScene và renderer adapter.
- React/DOM workspace, CodeMirror Script editor và Block editor.
- Pyodide trong module Web Worker; Run/Step/Stop, RPC và cooperative drone scheduling.
- Game API registry và TypeScript Game Core.

### Gameplay — nền tảng đã triển khai, còn cần kiểm chứng

- FarmState, ground, water, inventory, crop growth và harvest.
- Grass, Bush, Tree, Carrot, Pumpkin, Sunflower và Cactus.
- Maze/hedge/treasure, scarecrow/N-Queens và Dinosaur Hunt logic.
- Multi-drone runtime.
- Một số TFWR costs/yields/edge cases vẫn unverified; xem verification matrix.
- Entity visuals vẫn có placeholder/procedural assets.

### Progression — prototype/sandbox

- Research tree UI và ProgressionState đã tồn tại.
- Sandbox có thể khởi tạo unlock rộng; prerequisite/cost enforcement chưa phải player progression hoàn chỉnh.
- Chưa có lesson/mission evaluator hoặc economy cân bằng hoàn chỉnh.
- Cần xác định rõ sandbox profile và player profile.

### Backend, Auth và persistence — nền tảng đã triển khai

- FastAPI và Uvicorn.
- Supabase Auth/Google OAuth; guest flow.
- Supabase PostgreSQL migrations/RLS cho player state và scripts.
- Backend JWT verification và protected /api/me.
- Fairy API hỗ trợ guest và authenticated user.
- Giới hạn: Fairy sessions lưu in-memory, single-process; gameplay vẫn client-side và không có server-authoritative score validation.

### Fairy — phiên bản nền tảng đã triển khai

- Frontend chat UI.
- FastAPI session/message endpoints.
- Keyword/BM25-style retrieval từ allowlist tài liệu/code và curated TFWR notes.
- Gemini generation, model fallback/retry và output safeguards.
- Fairy chưa có quyền đọc live editor/game state, không chạy code và không điều khiển game. Các tính năng contextual tutor sâu hơn là công việc mở rộng, không phải phần hoàn toàn chưa tồn tại.

## Milestones còn lại

### P1 — Ổn định gameplay và simulation

1. Kiểm tra toàn bộ Game API exposed so với handler thực tế.
2. Xác minh costs, yields, growth, tick timing và entity edge cases.
3. Kiểm thử maze, scarecrow/N-Queens, Dinosaur Hunt và multi-drone end-to-end.
4. Tách cấu hình sandbox khỏi cấu hình người chơi.
5. Đảm bảo renderer phản ánh đúng snapshot và không tự nắm logic gameplay.

**Exit criteria:** gameplay loop ổn định, API contract rõ ràng, sandbox/player profile không bị nhầm lẫn.

### P1 — Progression và economy

1. Xác định research graph, prerequisites và unlock contract.
2. Thực thi cost deduction và prerequisite validation ở domain layer.
3. Cân bằng starting inventory, resource sinks và unlock pacing.
4. Kết nối research state với persistence khi thích hợp.
5. Phân biệt node label/UI placeholder với capability thực sự được hỗ trợ.

**Exit criteria:** progression có luật nhất quán, chi phí có hiệu lực và không quảng bá API chưa tồn tại.

### P2 — Mở rộng Fairy tutor

1. Cải thiện câu trả lời theo tài liệu và Game API hiện hành.
2. Tinh chỉnh RAG aliases, chunking, ranking và evaluation.
3. Cải thiện hướng dẫn hint-first, ngắn gọn và đúng câu hỏi.
4. Thiết kế context-sharing có chủ đích nếu sau này cần code/runtime context; không cấp quyền truy cập ngầm vào editor/game state.
5. Bổ sung adversarial tests và theo dõi chất lượng câu trả lời.

**Exit criteria:** Fairy trả lời đúng nguồn, nêu rõ khi thiếu dữ liệu và không vượt quá quyền được cấp.

### P2 — Backend hardening và persistence

1. Kiểm tra migrations/RLS trên Supabase target.
2. Xác minh guest/auth data boundary và script sync conflict handling.
3. Thiết kế shared store nếu cần nhiều backend workers/replicas cho Fairy sessions.
4. Hoàn thiện rate limits, observability, backup và recovery.
5. Nếu cần leaderboard/mission scoring, thiết kế server-side validation/replay trước khi phát hành tính năng đó.

**Exit criteria:** dữ liệu account được cô lập, save/load đáng tin cậy và giới hạn trust boundary được ghi rõ.

### P2 — Visual production

1. Chuẩn hóa low-poly art direction, scale và palette.
2. Thay placeholder mesh ưu tiên theo gameplay visibility.
3. Hoàn thiện scarecrow, Dinosaur Hat/Apple/tail và maze visuals.
4. Tối ưu geometry/material/draw calls.
5. QA ánh sáng, bóng, camera, responsive layout và performance.

**Exit criteria:** asset pipeline nhất quán và không gây regression hiệu năng.

### P0 — Release quality gates

1. Chạy typecheck, lint và production build trên đúng commit.
2. Chạy backend pytest và frontend tests hiện có; không giả định test script nếu package không khai báo.
3. Bổ sung/khôi phục test coverage cho Game Core, RPC và gameplay edge cases.
4. Browser E2E: startup, Pyodide preload, Run/Step/Stop, multi-drone, auth, persistence và Fairy.
5. Kiểm tra COOP/COEP/CSP trên deployment target.
6. Kiểm tra security boundary, RLS, secret handling và abuse/rate limiting.
7. Ghi nhận kết quả, lỗi còn tồn tại và quy trình rollback.

**Exit criteria:** release candidate có kết quả kiểm thử được ghi nhận và giới hạn còn lại minh bạch.

## Quy tắc chất lượng

- Game Core độc lập với React/Babylon.
- Worker không được mô tả là security sandbox.
- Không tin client inventory, unlock, run logs hoặc scores như bằng chứng cạnh tranh.
- TFWR-confirmed, inferred và Verdant-specific behavior phải được phân loại riêng.
- Không xem placeholder visuals là hoàn thiện art.
- Cập nhật roadmap khi implementation thay đổi.
