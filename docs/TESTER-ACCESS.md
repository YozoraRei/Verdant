# VERDANT — Truy cập bản thử nghiệm qua Internet

## Mục tiêu

Cho tester mở giao diện VERDANT bằng trình duyệt từ mạng bên ngoài thông qua Tailscale Funnel. Bản thử nghiệm được build ở chế độ production; không công khai Vite dev server.

## Kiến trúc

```text
Tester browser
    |
    | HTTPS
    v
Tailscale Funnel — https://verdant.tail3d3eba.ts.net
    |
    | proxy to localhost
    v
FastAPI / Uvicorn — 127.0.0.1:8000
    |-- /api/health
    |-- /assets/* and frontend static files
    `-- React SPA routes
```

FastAPI phục vụ `apps/web/dist` nếu thư mục build tồn tại. COOP và COEP được thêm ở middleware FastAPI cho document, static assets và worker scripts; các header này cần thiết cho SharedArrayBuffer/Pyodide.

## Yêu cầu trên máy chủ Windows

- Node.js 22 trở lên và pnpm 10.
- Python 3.11 trở lên.
- Tailscale đã đăng nhập và Funnel được phép sử dụng.
- Repository đang ở branch `feature/backend-auth-ai-tutor-db-network`.

## Cài đặt lần đầu hoặc sau khi cập nhật dependencies

Mở PowerShell tại thư mục gốc repository:

```powershell
pnpm install
`.\backend\.venv\Scripts\python.exe -m pip install -r .\backend\requirements.txt
```

Nếu chưa có virtual environment backend:

```powershell
py -3 -m venv backend\.venv
`.\backend\.venv\Scripts\python.exe -m pip install -r .\backend\requirements.txt
```

## Khởi chạy bản tester

1. Dừng các phiên bản VERDANT API đang chạy ở cổng 8000 (nếu có) bằng Ctrl+C trong terminal tương ứng.
2. Tại thư mục gốc repository, chạy:

```powershell
python main.py start
```

Lệnh này sẽ:
- Build frontend bằng `pnpm build`.
- Khởi chạy FastAPI phục vụ cả API và frontend build.
- Bind FastAPI vào `127.0.0.1:8000`, không mở cổng API trực tiếp trên LAN.
- Quản lý Tailscale Funnel cùng vòng đời launcher.

Giữ terminal này mở trong suốt thời gian tester sử dụng. Nhấn Ctrl+C sẽ dừng backend và tắt Funnel do launcher quản lý. Nếu cần chạy lâu dài/khởi động cùng Windows, cần thiết kế bước vận hành riêng; không giả định tiến trình hiện tự phục hồi sau reboot.

## Kiểm tra trước khi gửi link

Trên máy chủ:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health
tailscale funnel status
```

Kết quả health mong đợi:

```text
status  service
ok      verdant-api
```

Từ thiết bị ngoài mạng (ví dụ điện thoại tắt Wi-Fi, dùng 4G/5G), mở:

- Game: https://verdant.tail3d3eba.ts.net/
- Health check: https://verdant.tail3d3eba.ts.net/api/health

Trong trình duyệt tại trang game, mở DevTools Console và xác nhận:

```js
crossOriginIsolated
typeof SharedArrayBuffer !== "undefined"
```

Cả hai phải trả về `true`. Sau đó thử tải game, khởi tạo Python runtime, chạy một chương trình mẫu và kiểm tra nút Stop.

## Giới hạn và lưu ý bảo mật của bản thử nghiệm

- Hiện tại backend mới có health endpoint; chưa triển khai Supabase Auth, đăng nhập hoặc lưu tiến trình người dùng.
- URL Funnel là công khai. Chỉ chia sẻ cho nhóm tester dự kiến; không dùng dữ liệu cá nhân hoặc bí mật trong bản thử nghiệm.
- Chưa có cơ chế tài khoản để giới hạn người được chơi. Nếu cần tester-only access thực sự, cần triển khai lớp xác thực trước khi phát hành rộng.
- Không công khai Vite dev server, cổng 8000 trực tiếp, Windows Remote Desktop hoặc cổng quản trị.
- Máy chủ phải bật, có Internet, Tailscale kết nối và terminal launcher vẫn chạy.
- Pyodide mặc định được tải từ jsDelivr; tester cần truy cập được CDN. COEP/COOP phải có mặt trên trang và worker script.

## Tiêu chí hoàn tất

- [ ] `pnpm build` hoàn tất không lỗi.
- [ ] FastAPI trả health OK trên localhost.
- [ ] Funnel proxy tới `http://127.0.0.1:8000`.
- [ ] Trang game tải được từ mạng di động/mạng bên ngoài.
- [ ] `crossOriginIsolated === true` và SharedArrayBuffer khả dụng.
- [ ] Python worker khởi tạo thành công và chạy được chương trình mẫu.
- [ ] Tester xác nhận gameplay cơ bản trên thiết bị/mạng của họ.
