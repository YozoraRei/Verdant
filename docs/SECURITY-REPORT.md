# VERDANT: API và Pyodide Security (22/12/2026)
Chỉ thử trên máy cục bộ. Model inventory và setup guide (phần C, D) nằm ở `MODELS.md`.

## A. API Security
| # | Mức độ | Vấn đề | File/function | Trạng thái | Bằng chứng |
|---|---|---|---|---|---|
| A1 | High | Khách gọi Gemini không giới hạn | `main.py` `send_fairy_message` | **Đã sửa** (khách 6/phút, 30/ngày theo IP; user 15/phút, 200/ngày; toàn hệ thống 1000/ngày) | test: 429 + `Retry-After`; mở session mới không reset quota |
| A2 | Medium | Tạo session không giới hạn | `ai_sessions.py` `open` | **Đã sửa** (5/phút, 3 đang mở mỗi chủ, 500 tổng) | curl 7 lần: 201×5, 429×2; test trần tổng 503 |
| A3 | Medium | Không giới hạn kích thước body | `security.py` `RequestGuard` | **Đã sửa** (256 KB, kể cả chunked) | test và curl: 413 |
| A4 | Low | Không kiểm tra Content-Type | như trên | **Đã sửa** | test: 415 |
| A5 | Low | `X-Request-ID` tùy ý vào log | `request_observability` | **Đã sửa** | test |
| A6 | Medium | Thiếu security headers | `main.py`, `_headers` | **Sửa một phần:** nosniff, XFO, Referrer-Policy, CSP `frame-ancestors/object-src/base-uri`. Trang chính chưa có `script-src/connect-src` | test |
| A7 | Low | `/docs`, `/openapi.json` công khai | `main.py` | **Đã sửa** (bật bằng `ENABLE_API_DOCS=1`) | test: 404 |
| A8 | Low | Cấu hình CORS `*` kèm credentials | `get_allowed_origins` | **Đã sửa** (bỏ `*`) | đọc code; test origin lạ không được cấp |
| A9 | Low | Knowledge search công khai | `search_fairy_knowledge` | **Chỉ giới hạn 30/phút**, vẫn công khai | đọc code |

**Đã kiểm tra, đạt:** không token trả 401 (503 khi server chưa cấu hình auth); token sai hoặc hết hạn trả 401; user khác hoặc khách dùng session của user nhận 404. Không thấy Gemini key hay service-role key trong repo hoặc code client. `.env` đã được gitignore.

API contract không đổi; thêm các mã 413, 415, 429, 503.

## B. Pyodide Security
**Python trong Pyodide không phải sandbox.** Script vẫn lấy lại được builtins qua `__subclasses__()` và import `js`. Thay đổi này giới hạn những gì `js` làm được.

| # | Mức độ | Vấn đề | Giải pháp | Trước → sau (trình duyệt) |
|---|---|---|---|---|
| B1 | Medium | Python dùng `fetch`, `XMLHttpRequest`, `WebSocket`, `Worker`, `indexedDB`, `caches`… | `workers/lockdown.ts` xóa sau khi Pyodide load; CSP riêng cho Worker | 11 API dò được → 0 |
| B2 | Medium | Python gửi message giả bằng `postMessage` | giữ `postMessage` trong closure, xóa khỏi global | → `TypeError` |
| B3 | Medium | Main thread không validate message | `worker-message-guard.ts`, áp dụng cho Worker chính và Worker con | unit test với message giả |
| B4 | Low | Tạo lại hàm JS bằng `Function` | CSP không có `unsafe-eval` | → bị chặn |
| B5 | Low | Output không giới hạn | 2.000 ký tự/dòng, 100 dòng/giây, giữ 100 dòng | in liên tục 100.000 ký tự: Stop vẫn dừng |
| B6 | Low | Không giới hạn thời gian, CPU, memory | **Chưa sửa** | vòng lặp nuốt `BaseException`: Stop dừng được |

`localStorage` và `document` vốn không có trong Worker.

**Chương trình hợp lệ sau thay đổi:** spawn_drone + wait_for, import script khác và Step mode đều chạy. Trong lúc làm, lockdown ban đầu đã làm hỏng spawn/import (xóa nhầm `EventTarget.addEventListener`); đã sửa và thêm test.

**Đề xuất tiếp:** watchdog terminate Worker khi không có Game API call trong thời gian dài (hỏi người chơi trước, không tự giết vì script chạy vô hạn là hợp lệ); trần memory không đặt được từ JS nên chỉ có thể theo dõi; chạy Pyodide trong iframe khác origin nếu sau này cho chia sẻ script.

## E. Remaining Risks
- Giới hạn lưu trong bộ nhớ: reset khi restart, không chia sẻ giữa nhiều process. Nhiều instance cần Redis hoặc gateway.
- Kẻ tấn công đổi IP có thể dùng hết trần toàn hệ thống, khiến người khác bị 429. Cân nhắc bắt đăng nhập cho Fairy hoặc captcha.
- Sau reverse proxy không ở 127.0.0.1 phải đặt `FORWARDED_ALLOW_IPS`, nếu không mọi khách dùng chung một IP và quota.
- Trang chính chưa có CSP đầy đủ; token Supabase vẫn ở localStorage.
- Listener trên global của Worker vẫn gọi được qua prototype `EventTarget`; chỉ ảnh hưởng Worker của chính người chạy.
- Gian lận inventory/progression: ngoài phạm vi. Lịch sử chat Fairy dùng chung giữa các tài khoản trên một trình duyệt (từ báo cáo trước) chưa sửa.

## Thay đổi hành vi cần biết
Khách và user có quota; tab Fairy thứ tư làm session cũ nhất hết hạn; script không còn gọi mạng được qua `js`; output dài bị cắt.

## F. Verification
| Kiểm tra | Kết quả |
|---|---|
| Backend pytest | 70 đạt |
| Web test | 81 đạt, 7 lỗi có từ trước (N-Queens, script trong docs, Dinosaur Hat) |
| Typecheck, build | đạt |
| Lint | 4 lỗi có từ trước |
| `pnpm audit --prod`, `pip-audit` | không báo lỗ hổng |
| Trình duyệt (Vite preview) | các dòng B1–B6, spawn/import/step, GLB thử, file thiếu giữ placeholder |

**Chưa xác minh:** CSP Worker trên host tĩnh thật (`_headers`) và khi FastAPI phục vụ bản build trong trình duyệt (mới kiểm header bằng test); CSP ở `vite dev`; Gemini và Supabase thật; Firefox/Safari; tải đồng thời lớn; model có texture thật.
