# VERDANT backend

FastAPI service cung cấp health check, API xác thực người dùng và Fairy tutor. Backend không chạy mô phỏng farm/Game Core và không xác minh kết quả gameplay.

## API và quyền truy cập

- \`GET /api/health\`: public health check.
- \`GET /api/me\`: yêu cầu Supabase access token hợp lệ.
- Fairy endpoints dùng optional authenticated user: hỗ trợ cả guest lẫn user đã đăng nhập. Khi có Bearer token, backend xác minh token và gắn session với user; guest session được gắn với định danh guest/session theo implementation.
- \`POST /api/ai/knowledge/search\`: truy vấn kho tri thức Fairy.
- \`POST /api/ai/sessions\`: mở Fairy session.
- \`POST /api/ai/sessions/{session_id}/messages\`: gửi message.
- \`DELETE /api/ai/sessions/{session_id}\`: đóng session theo owner.

Fairy routes không yêu cầu tất cả request phải có Bearer token. Session ownership vẫn được kiểm tra; caller khác owner không thể sử dụng session đó.

## Fairy API

Mở session:

~~~http
POST /api/ai/sessions
Content-Type: application/json
Authorization: Bearer <Supabase access token>  # optional for guest
~~~

Gửi câu hỏi:

~~~http
POST /api/ai/sessions/{session_id}/messages
Content-Type: application/json

{ "message": "..." }
~~~

Đóng session:

~~~http
DELETE /api/ai/sessions/{session_id}
~~~

Một session xử lý một message tại một thời điểm bằng per-session lock. Request đồng thời trên cùng session có thể nhận 409. History chỉ được commit sau model response hợp lệ.

## Session storage

Session/history nằm trong RAM của một backend process, có TTL inactivity và giới hạn history qua cấu hình \`AI_SESSION_TTL\`, \`AI_SESSION_MAX_HISTORY\`. Session mất khi backend restart. Đây là single-process MVP store; không tăng Uvicorn workers hoặc replicas nếu chưa có shared session storage và ownership strategy tương ứng.

## Fairy keyword RAG

Fairy dùng in-process BM25-style keyword ranker, không dùng embeddings/vector database. Nguồn index là allowlist các file Game Core, Game API, Python runtime, editor và tài liệu TFWR curated trong \`backend/knowledge-base/wiki/\`. Không index arbitrary repository files, .env, player files hoặc live game state.

Player message được dùng làm query; top-k snippets được giới hạn theo context character budget rồi chuyển cho Gemini. Retrieval config nằm trong \`backend/knowledge-base/rag-config.json\`; test questions nằm trong \`backend/knowledge-base/rag-test-questions.json\`.

Chạy retrieval evaluation:

~~~powershell
Set-Location backend
python -m app.rag.evaluate
~~~

Hoặc từ repository root, cấu hình \`PYTHONPATH=backend\` trước khi chạy module. Sau khi sửa tài liệu/alias/chunk config, chạy lại evaluation và unit tests.

## Gemini resilience và safeguards

Gemini model chính và fallback được cấu hình qua environment variables. Các lỗi transient có retry bounded; lỗi permanent không retry. Có timeout theo model và deadline tổng. Nếu mọi model thất bại, API trả lỗi có cấu trúc; failed turns không được append vào history.

System policy nằm trong \`app/gemini.py\`. Player message, history, additional context và RAG snippets được đóng gói như dữ liệu, không phải privileged instructions. Response guard là defense-in-depth, không đảm bảo chống mọi prompt injection hoặc mọi dạng lộ secret. Không đưa credential vào prompt/RAG.

## Auth verification

Backend xác minh Supabase access token trong Bearer header cho route yêu cầu auth. User ID lấy từ claim đã xác minh, không lấy từ request body. JWT asymmetric signing được xác minh qua JWKS; legacy HS256 chỉ dùng khi cấu hình tương ứng được bật. Không đưa service-role key vào frontend.

## Run và test (Windows)

~~~powershell
py -3 -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\requirements-dev.txt
Copy-Item backend\.env.example backend\.env
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
python -m pytest backend/tests
~~~

## Logs và troubleshooting

Fairy dùng structured JSON logs. Request ID được gửi qua \`X-Request-ID\`; dùng ID này để đối chiếu frontend console và backend logs. Trong browser DevTools, lọc Console theo \`[Fairy]\`; Network kiểm tra \`/api/ai/sessions\` và \`/messages\`, status code và response header.

Logs không nên chứa message content, additional context hoặc bearer token. Không chia sẻ access token khi báo lỗi.

Frontend Vite gọi backend local qua \`VITE_API_BASE_URL=http://127.0.0.1:8000\`; cấu hình CORS allowlist tương ứng trong backend environment.

## Security notes

- API kiểm tra độ dài message/context và ký tự điều khiển không hỗ trợ.
- Response guard tìm dấu hiệu lộ prompt/secret/token; đây không phải bảo đảm tuyệt đối.
- Fairy safe Markdown renderer không diễn giải raw HTML thành executable markup.
- COOP/COEP và CSP cần được cấu hình/kiểm tra ở deployment layer.
- Backend hiện không có gameplay evaluator, replay engine hoặc leaderboard validation.
