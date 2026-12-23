# Python runtime

## Tổng quan

Python được thực thi bằng Pyodide (CPython/WebAssembly) trong module Web Worker. Worker giữ interpreter và thực thi source do người chơi cung cấp; Game Core và farm state vẫn ở main thread.

Các thành phần chính:
- \`PythonRuntimeController\`: lifecycle, Run/Step/Stop, worker generation, task/drone orchestration và kết nối Game Core.
- \`python-runtime.worker.ts\`: khởi tạo Pyodide, tạo namespace, thực thi Python và phát protocol messages.
- \`python-runtime-protocol.ts\`: kiểu message hai chiều giữa main thread và Worker.
- Cooperative scheduler: điều phối các continuation/task để hỗ trợ nhiều drone và các điểm suspend.
- \`GameCore.call()\`: xử lý API request, validation và commit state.

## Lifecycle

1. Runtime được preload trong quá trình khởi tạo game.
2. Khi Run, controller gửi source, module phụ thuộc và API manifest sang Worker.
3. Mỗi Run tạo namespace Python mới; interpreter có thể được tái sử dụng.
4. FarmState, inventory và progression nằm ngoài interpreter nên tiếp tục tồn tại giữa các lần Run.
5. Khi Stop, controller abort các request đang chờ, đánh thức các wait gate và dừng task/drone.
6. Nếu Worker không dừng đúng hạn, controller có thể teardown/restart Worker rồi preload lại; Game Core state vẫn ở main thread.

## Game API RPC

Python gọi API như hàm đồng bộ. Worker gửi request qua protocol/RPC đến main thread; controller gọi Game Core với context của Run, drone, AbortSignal và RunBudget. Sau validation/commit/effect, response được gửi lại Worker để Python tiếp tục hoặc nhận exception.

Các call path dùng SharedArrayBuffer/Atomics cho hành vi đồng bộ tương ứng; cooperative request/response dùng request ID. Không nên mô tả mọi drone như luôn chạy trên một Worker riêng: cooperative tasks có thể được scheduler luân phiên trong Worker, trong khi controller/protocol cũng hỗ trợ các execution path khác.

## Cooperative execution và giới hạn

Scheduler chia lượt thực thi để main thread còn xử lý Stop và phản hồi API. Giới hạn bước/thời gian mỗi lượt là chi tiết implementation có thể thay đổi; không nên coi một con số scheduler là giới hạn tài nguyên tổng của toàn bộ Run.

RunBudget, timeout và Stop là cơ chế quản lý thực thi, không phải giới hạn bảo mật chống người chơi có quyền kiểm soát browser.

## Cross-origin isolation

SharedArrayBuffer yêu cầu secure context và cross-origin isolation. Hosting phải cấu hình COOP/COEP tương ứng cho trang, Worker và tài nguyên liên quan. Kiểm tra cấu hình thực tế sau reverse proxy/static hosting; xem \`apps/web/public/_headers\` và cấu hình frontend.

## Security

Import restrictions/removed builtins là policy guardrails, **không phải sandbox bảo mật**. Người dùng kiểm soát browser và client-side state. Không dùng kết quả client làm bằng chứng score/mission cạnh tranh. Backend hiện không chạy lại Python gameplay.

Chỉ hỗ trợ Python. Chi tiết kiến trúc và file map: [DETAILED-ARCHITECTURE.md](DETAILED-ARCHITECTURE.md).
