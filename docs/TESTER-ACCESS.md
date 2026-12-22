# VERDANT — Truy cập bản thử nghiệm qua Internet

## Mục tiêu

Tester chỉ cần mở URL bằng trình duyệt; không cần clone repository, cài Node.js, Python hay tải source code. Máy chủ Windows của VERDANT đảm nhiệm build và phục vụ ứng dụng.

## Kiến trúc

```text
Tester browser
    | HTTPS
    v
Tailscale Funnel — https://verdant.tail3d3eba.ts.net
    | proxy to localhost
    v
FastAPI / Uvicorn — 127.0.0.1:8000
    |-- /api/health
    |-- frontend static assets
    `-- React SPA routes
```

FastAPI phục vụ `apps/web/dist` nếu thư mục build tồn tại. COOP và COEP được thêm qua middleware cho trang, static assets và worker scripts; các header này cần thiết cho SharedArrayBuffer/Pyodide.

## Yêu cầu trên MÁY CHỦ Windows (không phải máy tester)

- Repository VERDANT trên branch `feature/backend-auth-ai-tutor-db-network`.
- Node.js 22 trở lên và pnpm 10.
- Python 3.11 trở lên.
- Tailscale đã đăng nhập và Funnel được phép sử dụng.
- Kết nối Internet ổn định; máy chủ phải bật khi tester truy cập.

## Cài đặt trên máy chủ

Mở PowerShell tại thư mục gốc repository.

### 1. Cập nhật source

Chỉ thực hiện sau khi xác nhận đúng branch và working tree sạch; không pull đè lên thay đổi chưa commit:

```powershell
git branch --show-current
git status --short
git pull
```

Branch mong đợi: `feature/backend-auth-ai-tutor-db-network`.

### 2. Cài dependencies (lần đầu hoặc khi dependencies thay đổi)

```powershell
pnpm install
py -3 -m venv backend\.venv
.\backend\.venv\Scripts\python.exe -m pip install -r .\backend\requirements.txt
```

Nếu virtual environment `backend\.venv` đã tồn tại, không cần tạo lại; chỉ chạy lệnh pip install khi requirements thay đổi.

## Khởi chạy bản tester

1. Dừng phiên bản VERDANT API đang chạy ở cổng 8000 (nếu có) bằng Ctrl+C trong terminal tương ứng.
2. Tại thư mục gốc repository, chạy:

```powershell
python main.py start
```

Lệnh này sẽ:
- Build frontend bằng `pnpm build`.
- Khởi chạy FastAPI phục vụ API và frontend build.
- Bind FastAPI vào `127.0.0.1:8000`, không mở cổng API trực tiếp trên LAN.
- Chuyển Funnel sang chế độ do launcher quản lý cùng vòng đời `main.py`.

Giữ terminal này mở trong suốt thời gian tester sử dụng. Nhấn Ctrl+C sẽ dừng backend và tắt Funnel do launcher quản lý. Không chạy đồng thời một phiên bản API khác trên cổng 8000.

## Kiểm tra

### Trên máy chủ

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health
tailscale funnel status
```

Health mong đợi: `status = ok`, `service = verdant-api`. Funnel phải trỏ tới `http://127.0.0.1:8000`.

### Từ mạng bên ngoài

Dùng điện thoại tắt Wi-Fi (4G/5G) hoặc một mạng khác:

- Game: https://verdant.tail3d3eba.ts.net/
- Health check: https://verdant.tail3d3eba.ts.net/api/health

Trong DevTools Console trên trang game, kiểm tra:

```js
crossOriginIsolated
typeof SharedArrayBuffer !== "undefined"
```

Cả hai cần trả về `true`. Tiếp theo, thử tải game, khởi tạo Python runtime, chạy chương trình mẫu và kiểm tra nút Stop.

## Giới hạn và lưu ý bảo mật

- Backend có health endpoint công khai và `/api/me` (cần Supabase access token); đăng nhập Google qua Supabase Auth đã được tích hợp (xem `docs/AUTH-SETUP.md`), chưa lưu tiến trình người dùng.
- Funnel URL công khai: bất kỳ ai có URL đều có thể truy cập. Hiện chưa có allowlist hoặc cổng đăng nhập. Không đưa dữ liệu cá nhân, thông tin bí mật hoặc dữ liệu nhạy cảm vào bản thử nghiệm.
- Không công khai Vite dev server, cổng 8000 trực tiếp, Windows Remote Desktop hoặc cổng quản trị.
- Máy chủ phải bật, có Internet, Tailscale kết nối và tiến trình launcher vẫn chạy.
- Pyodide mặc định tải từ jsDelivr; trình duyệt tester cần truy cập được CDN.
- Đây là quy trình chạy thủ công; chưa cấu hình tự khởi động sau reboot hoặc tự phục hồi khi tiến trình lỗi.

## Tiêu chí nghiệm thu

- [ ] `pnpm build` hoàn tất không lỗi.
- [ ] FastAPI trả health OK trên localhost.
- [ ] Funnel proxy tới `http://127.0.0.1:8000`.
- [ ] Trang game tải được từ mạng bên ngoài.
- [ ] `crossOriginIsolated === true` và SharedArrayBuffer khả dụng.
- [ ] Python worker khởi tạo thành công và chạy được chương trình mẫu.
- [ ] Tester xác nhận gameplay cơ bản trên thiết bị/mạng của họ.
