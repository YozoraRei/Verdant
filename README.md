# VERDANT

**VERDANT** là một trò chơi nông trại kết hợp lập trình chạy trên trình duyệt. Người chơi viết Python để điều khiển drone, tự động hóa công việc trong nông trại và thử nghiệm các thuật toán trong thế giới 3D tương tác.

Dự án kết hợp môi trường thực thi Python, mô phỏng nông trại, các trình chỉnh sửa mã trực quan, hệ thống lưu trữ dữ liệu người chơi và **Fairy** — trợ lý AI hướng dẫn lập trình.

## Tính năng

### Nông trại lập trình
- Khám phá và tương tác với nông trại 3D được dựng bằng Babylon.js.
- Viết mã Python để di chuyển drone và tự động hóa các hoạt động canh tác như cày đất, gieo hạt, tưới nước và thu hoạch.
- Tương tác với cây trồng, các loại địa hình, nước, kho đồ, mê cung và những nội dung được mở khóa thông qua nghiên cứu.
- Khám phá các cơ chế gameplay bổ sung như bù nhìn/N-Queens và Dinosaur Hunt; mức độ hoàn thiện logic và hình ảnh được mô tả riêng trong tài liệu kỹ thuật.
- Sử dụng nhiều drone phối hợp để phân chia công việc thành các nhiệm vụ độc lập.
- Theo dõi trạng thái nông trại và thời gian trong thế giới khi chương trình đang chạy.

### Python và lập trình trực quan
- Chạy Python bằng Pyodide bên trong Web Worker.
- Sử dụng trình chỉnh sửa Script dựa trên CodeMirror, có hỗ trợ ngôn ngữ Python và gợi ý Game API.
- Sử dụng trình chỉnh sửa Block trực quan để xây dựng chương trình bằng các hành động, điều kiện, vòng lặp và hàm.
- Chạy, thực thi từng bước và dừng chương trình.
- Giữ nguyên trạng thái nông trại giữa các lần chạy, trong khi mỗi lần chạy sử dụng một không gian tên Python mới.

### Trợ lý AI Fairy
- Đặt câu hỏi cho Fairy về Python, các khái niệm lập trình và cách chơi VERDANT.
- Fairy truy xuất tài liệu liên quan của dự án và nguồn tham khảo được tuyển chọn trước khi tạo câu trả lời.
- Các phiên hội thoại được quản lý bởi backend và có thể sử dụng mô hình Gemini cùng cơ chế dự phòng.
- Fairy được thiết kế để giải thích và hướng dẫn, không trực tiếp thực hiện nhiệm vụ trong trò chơi thay cho người chơi.

### Tài khoản và dữ liệu người chơi
- Tiếp tục chơi với tư cách khách hoặc đăng nhập Google thông qua Supabase Auth.
- Lưu hồ sơ người chơi đã đăng nhập, kho đồ, nghiên cứu đã mở khóa và mã nguồn thông qua Supabase.
- Tiến trình của khách được lưu cục bộ trong trình duyệt hiện tại.
- Backend xác minh Supabase access token đối với các API yêu cầu xác thực tài khoản.

### Âm thanh
- Trình phát nhạc tích hợp, hỗ trợ chọn bài, điều khiển phát nhạc, điều chỉnh âm lượng và lặp lại.

## Công nghệ sử dụng

| Hạng mục | Công nghệ |
| --- | --- |
| Frontend | React 19, TypeScript 5.9, Vite 7 |
| Kết xuất 3D | Babylon.js 8 |
| Trình chỉnh sửa Python | CodeMirror 6 |
| Môi trường chạy Python | Pyodide trong Web Worker |
| Backend API | Python, FastAPI, Uvicorn |
| Trợ lý AI | Google Gemini API |
| Truy xuất tri thức | Truy xuất từ khóa/BM25 trong tiến trình |
| Xác thực và cơ sở dữ liệu | Supabase Auth và PostgreSQL |
| Trình quản lý gói | pnpm 10 workspaces |
| Yêu cầu môi trường chạy | Node.js 22+ và Python 3 |

## Kiến trúc

Ở mức tổng quan, ứng dụng được chia thành ba phần:

- **Web client (apps/web)** — giao diện React, cảnh nông trại Babylon.js, các trình chỉnh sửa, thành phần xác thực và trải nghiệm người chơi.
- **Game Core (apps/web/src/game-core)** — trạng thái nông trại và drone, Game API đã đăng ký, tiến trình, nhịp cập nhật thế giới và điều phối thực thi mã.
- **Backend (backend)** — các endpoint FastAPI, xác minh token Supabase, quản lý phiên Fairy, tích hợp Gemini và truy xuất tri thức.

Python chạy trong một Web Worker riêng. Các lệnh gọi Game API được gửi qua cầu nối RPC đến Game Core, nơi quản lý và xác thực trạng thái nông trại phía client. Backend cung cấp dịch vụ tài khoản và AI; backend không chịu trách nhiệm mô phỏng trò chơi theo mô hình server-authoritative.

## Bắt đầu

### Yêu cầu trước khi cài đặt

- Node.js **22 trở lên**
- pnpm **10**
- Python **3**
- Trình duyệt hiện đại có WebGL và hỗ trợ các tính năng cross-origin isolation cần thiết cho môi trường chạy Python

### 1. Cài đặt các gói phụ thuộc

Chạy lệnh sau tại thư mục gốc của repository:

```bash
pnpm install
```

### 2. Cấu hình biến môi trường

Tạo các tệp môi trường cục bộ từ tệp mẫu:

**Frontend**

```bash
cp apps/web/.env.example apps/web/.env.local
```

Thiết lập URL dự án Supabase và publishable key nếu muốn sử dụng đăng nhập Google và lưu dữ liệu người chơi trên cloud. Khi chạy frontend Vite và backend FastAPI trên hai cổng riêng biệt, hãy thiết lập:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000
```

**Backend**

```bash
cp backend/.env.example backend/.env
```

Thiết lập tối thiểu các giá trị sau cho những dịch vụ tương ứng:

- **GEMINI_API_KEY** — bắt buộc để Fairy tạo câu trả lời AI.
- **SUPABASE_URL** — bắt buộc để backend xác minh Supabase access token.
- **SUPABASE_JWT_SECRET** — chỉ dùng cho các dự án Supabase cũ sử dụng ký JWT HS256. Để trống nếu dự án sử dụng khóa ký bất đối xứng.
- **CORS_ORIGINS** — thêm chính xác địa chỉ frontend khi sử dụng hai máy chủ phát triển riêng biệt, ví dụ: http://localhost:5173.

Chỉ đưa các giá trị Supabase công khai vào biến môi trường frontend. Giữ thông tin xác thực Gemini, JWT secret và mọi service-role credential ở backend; tuyệt đối không commit các tệp môi trường chứa thông tin thật.

### 3. Khởi chạy ứng dụng ở chế độ phát triển

Trình khởi chạy tại thư mục gốc sẽ khởi động backend FastAPI và máy chủ phát triển Vite:

```bash
python main.py
```

Trên Windows, bạn cũng có thể chạy:

```powershell
py main.py
```

Mở địa chỉ Vite được hiển thị trong terminal (thông thường là http://localhost:5173). Nhấn Ctrl+C để dừng các dịch vụ.

Trình khởi chạy sẽ tạo backend/.venv và cài đặt các gói backend khi cần. Nếu muốn chạy riêng từng dịch vụ, hãy khởi động FastAPI bằng các lệnh:

```bash
python -m venv backend/.venv
# Kích hoạt môi trường ảo, sau đó chạy:
pip install -r backend/requirements.txt
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

Mở một terminal khác và chạy:

```bash
pnpm dev
```

Khi chạy hai máy chủ riêng biệt, hãy đảm bảo VITE_API_BASE_URL và CORS_ORIGINS khớp với các địa chỉ cục bộ đang sử dụng.

## Các lệnh thường dùng

Chạy các lệnh sau tại thư mục gốc của repository:

| Lệnh | Mô tả |
| --- | --- |
| pnpm dev | Khởi động máy chủ phát triển web |
| pnpm build | Kiểm tra kiểu dữ liệu và build ứng dụng web |
| pnpm preview | Xem trước bản build frontend production |
| pnpm typecheck | Chạy kiểm tra TypeScript |
| pnpm lint | Chạy ESLint |
| pnpm test | Chạy các bài kiểm thử frontend |
| python -m pytest backend/tests | Chạy các bài kiểm thử backend |

Để build và chạy ứng dụng production cục bộ thông qua backend:

```bash
python main.py build
python main.py start --no-funnel
```

Backend sẽ phục vụ frontend đã build khi thư mục apps/web/dist tồn tại. Chế độ start mặc định của trình khởi chạy cũng sẽ thử khởi động Tailscale Funnel; sử dụng --no-funnel nếu chỉ muốn chạy cục bộ.

## Cấu trúc repository

```text
.
├── apps/
│   └── web/
│       ├── public/              # Tài nguyên tĩnh, model, âm thanh
│       └── src/
│           ├── adapters/        # Các bộ chuyển đổi kết xuất
│           ├── auth/            # Xác thực Supabase và dữ liệu người chơi
│           ├── components/      # Giao diện nông trại, editor, kho đồ, Fairy, âm thanh
│           ├── config/          # Cấu hình frontend
│           ├── editor/          # Logic của Script editor và Block editor
│           ├── game-core/
│           │   ├── api/         # Đăng ký và thực thi Game API
│           │   ├── drone/       # Điều khiển và trạng thái drone
│           │   ├── farm/        # Mô phỏng nông trại và các thực thể
│           │   ├── progression/ # Trạng thái nghiên cứu và mở khóa
│           │   └── runtime/     # Môi trường chạy Python và bộ lập lịch
│           ├── hooks/
│           └── workers/         # Pyodide worker
├── backend/
│   ├── app/                     # FastAPI, xác thực, Fairy, RAG
│   ├── knowledge-base/          # Tài liệu tham khảo được tuyển chọn cho Fairy
│   └── tests/
├── docs/                        # Tài liệu dự án và kỹ thuật
├── supabase/
│   ├── migrations/
│   └── tests/
├── main.py                      # Trình khởi chạy phát triển và production
├── package.json
└── pnpm-workspace.yaml
```

## Tài liệu

Tài liệu kỹ thuật chi tiết hơn có tại [docs/](docs/README.md):

- [Kiến trúc](docs/ARCHITECTURE.md)
- [Phân tích kiến trúc và implementation chi tiết](docs/DETAILED-ARCHITECTURE.md)
- [Gameplay](docs/GAMEPLAY.md)
- [Game engine](docs/GAME_ENGINE.md)
- [Tài liệu tham chiếu Game API](docs/GAME_API.md)
- [Môi trường chạy Python](docs/PYTHON_RUNTIME.md)
- [Nhiều drone](docs/MULTIPLE_DRONE.md)
- [N-Queens và cơ chế bù nhìn](docs/N_QUEENS.md)
- [Đăng nhập Google và cấu hình Supabase](docs/AUTH-SETUP.md)
- [Backend và Fairy API](backend/README.md)

## Nguồn tham khảo và ghi nhận

VERDANT có tham khảo **The Farmer Was Replaced (TFWR)** trong quá trình nghiên cứu và thiết kế một số cơ chế nông trại, cây trồng, tài nguyên, thời gian thực thi và lập trình tự động hóa bằng drone.

- **Nguồn tham khảo chính:** [The Farmer Was Replaced Wiki](https://thefarmerwasreplaced.wiki.gg/).
- **Phạm vi tham khảo:** các trang wiki về thực thể, cây trồng, tăng trưởng, chi phí gieo trồng, thu hoạch, nước, phân bón, nghiên cứu và quy tắc thực thi.
- **Đối chiếu trong VERDANT:** xem [ma trận kiểm chứng mức độ tương đồng với TFWR](docs/references/tfwr-verification.md) để biết cơ chế nào đã được tham khảo, triển khai, đơn giản hóa, chưa xác minh hoặc chưa hỗ trợ.
- **Tài liệu nghiên cứu khác:** xem [thư mục nguồn tham khảo](docs/references/README.md).

VERDANT là dự án độc lập, không phải sản phẩm chính thức, bản chuyển thể được ủy quyền hay dự án có liên kết với nhà phát triển của TFWR. VERDANT chỉ sử dụng TFWR làm nguồn tham khảo về ý tưởng và cơ chế được ghi rõ trong tài liệu; không tuyên bố sở hữu trò chơi, tên thương hiệu hoặc tài sản trí tuệ của TFWR. Quyền đối với TFWR và các tài sản liên quan thuộc về chủ sở hữu tương ứng. Mức độ triển khai trong VERDANT không đồng nghĩa với việc tái tạo hoàn toàn TFWR.

## Sử dụng AI trong quá trình phát triển

AI được sử dụng như một công cụ hỗ trợ trong quá trình nghiên cứu, thiết kế và phát triển VERDANT — không chỉ là một tính năng bên trong trò chơi.

Các công cụ AI hỗ trợ trong những công việc như:

- **Nghiên cứu và phân tích:** tìm hiểu hướng triển khai, phân tích giải pháp kỹ thuật, đối chiếu tài liệu và đánh giá các lựa chọn kiến trúc.
- **Lập trình:** hỗ trợ đề xuất, viết và chỉnh sửa code, tạo các bản vá theo phạm vi cụ thể, giải thích code và hỗ trợ xử lý lỗi.
- **Kiểm tra và tối ưu:** hỗ trợ rà soát code, phân tích vấn đề hiệu năng, bảo mật, khả năng tương thích và đề xuất các trường hợp kiểm thử.
- **Tài liệu và nội dung:** hỗ trợ soạn thảo, chỉnh sửa README, tài liệu kỹ thuật, hướng dẫn và nội dung trong dự án.
- **Thiết kế trải nghiệm:** hỗ trợ brainstorm và đánh giá các phương án giao diện, gameplay và trải nghiệm học lập trình.

Một số công cụ được sử dụng trong quy trình làm việc gồm **ChatGPT** và **Claude**. Mức độ hỗ trợ thay đổi tùy hạng mục; không có nghĩa toàn bộ mã nguồn hoặc nội dung của VERDANT được tạo tự động bởi AI.

**Vai trò và trách nhiệm của con người:** AI đưa ra gợi ý hoặc nội dung hỗ trợ, còn quyết định về kiến trúc, lựa chọn giải pháp, phạm vi thay đổi, tích hợp và chấp nhận kết quả thuộc về người phát triển. Code và thay đổi do AI đề xuất cần được xem xét, kiểm tra và thử nghiệm trước khi sử dụng. AI có thể đưa ra thông tin sai hoặc code có lỗi nên không được xem là nguồn xác thực duy nhất.

### AI được tích hợp trong sản phẩm: Fairy

Ngoài việc hỗ trợ phát triển, VERDANT còn tích hợp **Fairy**, trợ lý AI giúp người chơi học Python và tìm hiểu cơ chế trò chơi.

- **Nhà cung cấp mô hình:** Fairy sử dụng Google Gemini API để tạo câu trả lời.
- **Cách cung cấp ngữ cảnh:** backend truy xuất các đoạn tài liệu liên quan từ mã nguồn Game Core, Game API, Python runtime, trình chỉnh sửa và kho tài liệu tham khảo được tuyển chọn trước khi gọi mô hình.
- **Mục đích:** giải thích khái niệm lập trình, hỗ trợ người chơi hiểu Game API và trả lời câu hỏi về VERDANT. Fairy không trực tiếp điều khiển drone hoặc thực hiện nhiệm vụ trong nông trại thay người chơi.
- **Nguồn tri thức:** Fairy sử dụng cơ chế truy xuất từ khóa/BM25 trong backend; đây không phải hệ thống tìm kiếm vector hoặc fine-tuning mô hình.
- **Giới hạn:** câu trả lời do AI tạo có thể không chính xác, thiếu ngữ cảnh hoặc lỗi thời. Người chơi nên kiểm tra lại thông tin quan trọng với tài liệu dự án và nguồn tham khảo gốc.

## Lưu ý

- Mô phỏng nông trại và Game Core chạy trong trình duyệt. Đây không phải hệ thống multiplayer hoặc chấm điểm cạnh tranh theo mô hình server-authoritative.
- Lịch sử phiên Fairy được lưu trong bộ nhớ của tiến trình backend và sẽ hết hạn sau một khoảng thời gian không hoạt động; khởi động lại backend sẽ xóa các phiên đang hoạt động. Chỉ chạy một tiến trình backend, trừ khi hệ thống lưu trữ phiên dùng chung được triển khai.
- Môi trường chạy Python yêu cầu các header cross-origin isolation được cấu hình bởi ứng dụng web. Nếu triển khai phía sau proxy hoặc static host, hãy giữ nguyên các header COOP/COEP cần thiết.
- Cần cấu hình các dịch vụ bên ngoài và biến môi trường trước khi sử dụng đăng nhập Google, lưu dữ liệu cloud hoặc tính năng trả lời AI.

---

Được phát triển cùng VERDANT.
