# Tổng quan dự án

VERDANT là game lập trình nông trại chạy trên web, lấy cảm hứng từ The Farmer Was Replaced (TFWR). Người chơi viết Python để điều khiển drone, tự động hóa công việc trong nông trại và thử nghiệm thuật toán trong môi trường 3D.

## Phạm vi sản phẩm hiện tại

Ứng dụng hiện có:
- Mô phỏng nông trại và drone trong trình duyệt.
- Python runtime bằng Pyodide/Web Worker, Game API và điều phối nhiều drone.
- Script editor và Block editor.
- Các cơ chế gameplay như cây trồng, inventory, research state, mê cung, bù nhìn/N-Queens và Dinosaur Hunt.
- Tài khoản khách hoặc Google OAuth qua Supabase Auth.
- Lưu player state và scripts của tài khoản bằng Supabase PostgreSQL/RLS.
- Fairy, trợ lý AI sử dụng FastAPI, keyword/BM25 retrieval và Gemini.

## Kiến trúc và giới hạn quan trọng

Frontend/Game Core là nơi mô phỏng gameplay. Backend hiện cung cấp dịch vụ tài khoản/API/Fairy, **không phải authoritative game server**. Không có server-side gameplay replay, mission evaluator hay xác minh leaderboard/score chống gian lận.

Fairy là trợ lý giải thích Python và kiến thức VERDANT; Fairy không thực thi code, không đọc live editor/game state và không điều khiển drone.

Các tính năng có code trong repository không mặc nhiên được xem là hoàn thiện hoặc đã qua kiểm thử production. TFWR fidelity chỉ ở mức từng cơ chế; xem [ma trận kiểm chứng](references/tfwr-verification.md).

## Những phần chưa phải hệ thống hoàn chỉnh

- Hệ thống bài học/nhiệm vụ có evaluator authoritative.
- Multiplayer hoặc kết quả thi đấu được server xác minh.
- Hệ thống achievement/leaderboard đáng tin cậy trước client tampering.
- Fairy session store dùng chung nhiều backend replica.
- Pipeline art asset cuối cùng và visual parity hoàn chỉnh cho mọi entity.

## Tài liệu

Bắt đầu từ [docs/README.md](README.md) và [phân tích kiến trúc chi tiết](DETAILED-ARCHITECTURE.md).
