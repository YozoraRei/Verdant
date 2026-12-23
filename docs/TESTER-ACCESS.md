# VERDANT — Truy cập bản thử nghiệm qua Internet

## Mục tiêu

Tester mở URL bằng trình duyệt; không cần clone repository hoặc cài toolchain. Máy chủ Windows build và phục vụ ứng dụng.

## Kiến trúc

~~~text
Tester browser
    | HTTPS
    v
Tailscale Funnel
    | proxy to localhost
    v
FastAPI / Uvicorn — 127.0.0.1:8000
    |-- /api/health
    |-- frontend static assets
    -- React SPA routes
~~~

FastAPI phục vụ apps/web/dist nếu bản build tồn tại. COOP/COEP headers cần thiết cho SharedArrayBuffer/Pyodide; phải kiểm tra trên URL public thực tế.

## Yêu cầu trên máy chủ Windows

- Repository VERDANT, branch main (xác nhận lại branch trước khi deploy).
- Node.js 22+, pnpm 10 và Python 3.
- Tailscale đã đăng nhập và Funnel được phép sử dụng.
- Các biến môi trường Supabase/Gemini đã cấu hình trong file backend/frontend tương ứng nếu muốn bật dịch vụ đó.
- Máy chủ có Internet và phải bật trong thời gian tester truy cập.

## Cập nhật source

Chỉ pull khi working tree sạch và đã xác nhận đúng branch:

~~~powershell
git branch --show-current
git status --short
git pull origin main
~~~

Không pull đè lên thay đổi local chưa commit.

## Cài dependencies

~~~powershell
pnpm install
py -3 -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
~~~

Nếu virtual environment đã tồn tại thì không cần tạo lại.

## Build và khởi chạy

Dừng phiên bản đang chiếm cổng 8000, sau đó chạy tại repository root:

~~~powershell
python main.py start
~~~

Lệnh start build frontend, chạy FastAPI phục vụ API và frontend build. Theo cấu hình launcher hiện tại, Tailscale Funnel có thể được bật cùng vòng đời tiến trình; dùng python main.py start --no-funnel nếu chỉ muốn chạy cục bộ.

Giữ terminal mở trong thời gian tester sử dụng. Ctrl+C dừng các tiến trình do launcher quản lý. Không chạy hai backend cùng chiếm cổng 8000.

## Kiểm tra trên máy chủ

~~~powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health
tailscale funnel status
~~~

Health endpoint mong đợi trả trạng thái OK. Funnel phải proxy đến FastAPI local theo cấu hình hiện hành.

## Kiểm tra từ mạng bên ngoài

Mở URL Funnel của deployment hiện tại (lấy URL thực tế từ tailscale funnel status; không dùng URL cũ nếu đã thay đổi).

Trong DevTools Console:

~~~js
crossOriginIsolated
typeof SharedArrayBuffer !== "undefined"
~~~

Cả hai cần trả về true. Sau đó kiểm tra tải game, Python preload, chạy chương trình, Step và Stop.

## Auth và dữ liệu người chơi

- Có thể chơi dưới dạng guest; guest state được lưu cục bộ trong browser hiện tại.
- Đăng nhập Google đi qua Supabase Auth.
- Player state và scripts của tài khoản đăng nhập được lưu qua Supabase/PostgreSQL theo RLS; khả năng sử dụng phụ thuộc cấu hình Supabase và migrations đã áp dụng.
- /api/me yêu cầu Supabase access token hợp lệ.
- Fairy routes hỗ trợ guest hoặc user đăng nhập; session được quản lý trong bộ nhớ backend.
- Backend hiện không xác minh gameplay hoặc score theo mô hình server-authoritative.

## Giới hạn và bảo mật

- Funnel URL có thể truy cập công khai với bất kỳ ai biết URL; không chia sẻ dữ liệu nhạy cảm.
- Không expose Vite dev server, cổng 8000 trực tiếp ra Internet, Remote Desktop hoặc cổng quản trị.
- Pyodide có thể cần tải runtime từ CDN; tester cần kết nối được CDN tương ứng.
- Fairy sessions mất khi backend restart và hiện là single-process store.
- Cần kiểm tra COOP/COEP/CSP trên host/proxy thực tế.
- Đây là quy trình vận hành thủ công; không giả định có auto-start, health recovery hoặc deployment pipeline nếu chưa cấu hình.

## Tiêu chí nghiệm thu

- [ ] Build frontend thành công.
- [ ] FastAPI health check OK.
- [ ] Funnel proxy đến FastAPI.
- [ ] Trang game tải từ mạng bên ngoài.
- [ ] crossOriginIsolated và SharedArrayBuffer khả dụng.
- [ ] Python worker khởi tạo và chạy được chương trình mẫu.
- [ ] Run/Step/Stop hoạt động.
- [ ] Guest flow và Google sign-in được kiểm tra riêng.
- [ ] Cloud player data và Fairy được kiểm tra nếu dịch vụ tương ứng đã cấu hình.
