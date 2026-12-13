# Kiến trúc VERDANT — Đánh giá và hướng tái cấu trúc

> Tài liệu phản ánh mã nguồn tại nhánh feature/gameplay-engine-rework. Phân biệt rõ hành vi đã thấy trong source với phần cần kiểm thử runtime.

## 1. Kiến trúc hiện tại

Repository là pnpm workspace gồm ứng dụng web React/TypeScript, Babylon.js scene và Game Core ở phía client. Python chạy bằng Pyodide trong Web Worker; Game Core trên main thread giữ trạng thái nông trại và xác thực Game API.

Các lớp đang tồn tại:

1. **Python Runtime:** tải Pyodide, quản lý Worker, namespace và vòng đời Run.
2. **Continuation Bridge / Transform:** chuyển một phần Python code thành generator có thể tạm dừng tại Game API boundary.
3. **Cooperative Drone Scheduler:** quản lý task, ready queue, spawn, wait, lỗi và cancellation.
4. **Game API Registry:** định nghĩa API, kiểu tham số, unlock, validation và handler.
5. **Game Core:** thực thi API theo pipeline validate → commit → charge → animate.
6. **FarmState / ProgressionState / DroneManager:** nguồn dữ liệu authoritative trong client hiện tại.
7. **Babylon adapter / React UI:** hiển thị world, Drone, farm và code workspace.

## 2. Những điểm đã xác minh từ source

### Python và Multiple Drone

- Normal Run dùng một Pyodide Worker và một Python interpreter cho root cùng child Drone.
- Mỗi Drone có continuation/generator riêng; local frame của function tách biệt theo task.
- Python heap và module globals vẫn dùng chung. Đây không phải memory isolation giữa các interpreter.
- Step mode còn giữ compatibility path Worker-per-Drone và có semantics khác Normal Run.
- Game API request hiện được dispatch tuần tự qua FIFO queue để giữ thứ tự commit trên FarmState dùng chung.
- Scheduler trước rework tạo một timer cho mỗi task step. Nhánh làm việc hiện xử lý tối đa 32 continuation steps trong một Worker turn trước khi nhường event loop.
- Lỗi task hiện không còn tự động hủy child task; cancellation toàn cục vẫn là trách nhiệm của Stop/reset.

### Simulation

- FarmState dùng world tick cố định 20 TPS, tách khỏi execution units của Game API.
- GameCore commit state trước khi chờ animation.
- WorldTickController giới hạn số tick xử lý trong một frame; phần backlog hiện được giữ lại thay vì bị loại bỏ khi frame chậm.
- Khi tab bị ẩn, clock owner reset accumulator; không có offline simulation.

### Frontend

- World dùng Babylon.js; code workspace và HUD dùng React/DOM.
- Phần hub/platform phía tây cùng house/slaughterhouse landmark đã được loại bỏ khỏi hàm dựng farm scene.
- Việc loại bỏ toàn bộ integration của livestock, bee và các API liên quan vẫn chưa hoàn tất.

## 3. Rủi ro và nợ kỹ thuật

| Khu vực | Vấn đề | Hướng xử lý |
|---|---|---|
| Python scheduler | Một biểu thức đồng bộ nặng vẫn có thể chiếm Worker; cooperative scheduling không phải preemption | Giữ checkpoint có giới hạn, kiểm thử script dài |
| Game API dispatch | Một request animation đang chờ sẽ giữ lượt dispatch API tiếp theo | Không bỏ FIFO khi chưa có phân loại query/action và cơ chế commit an toàn |
| Shared interpreter | Globals chia sẻ giữa Drone; local frames riêng | Tài liệu hóa semantics, không quảng bá là process isolation |
| Step mode | Runtime cũ khác Normal Run | Giữ compatibility, xác định phạm vi hỗ trợ rõ |
| FarmState | Chứa bee và liên kết sang world expansion có livestock/building/maze | Tách và loại bỏ integration không thuộc scope, giữ maze nếu còn phù hợp |
| Frontend | FarmScene còn nhiều mesh/effect gắn với hệ thống cũ | Loại bỏ cùng lúc với domain/API để tránh UI tham chiếu state đã xóa |
| Verification | CI workflow cũ chưa bao phủ nhánh rework; chưa có kết quả browser smoke test | Mở rộng branch filter; chạy typecheck/test/lint/build và browser QA |

## 4. Kiến trúc mục tiêu

Python Source
  → Pyodide Runtime
  → Language Execution Adapter
  → Drone Continuation Contexts
  → Multiple Drone Scheduler
  → Game Command Interface
  → Farm Simulation Engine
  → Authoritative Game State
  → Challenge Validation

Game Engine không phụ thuộc vào Pyodide. Runtime chỉ chuyển chương trình thành command; Game Core kiểm tra quyền, tham số và trạng thái trước khi commit. Renderer chỉ quan sát state/effect và không được tự thay đổi gameplay.

Python là language adapter duy nhất trong phạm vi triển khai hiện tại. Không thêm C/C++ runtime.

## 5. Phạm vi rework

- Tối ưu Python continuation và lifecycle; giữ đúng semantics cancellation.
- Bảo đảm Drone task độc lập về tiến trình và local frame; công khai rõ giới hạn shared interpreter.
- Giữ deterministic world tick và thứ tự commit; animation không quyết định kết quả.
- Loại bỏ livestock, animal mechanics, bee/beekeeping và integration liên quan khỏi active gameplay; chuyển source legacy sang Legacy/gameplay/.
- Loại bỏ house/platform khỏi farm scene.
- Bổ sung crop challenges dựa trên mechanics đã xác minh của TFWR.
- Bổ sung Scarecrow và N-Queens như thiết kế gốc VERDANT; tách influence production khỏi validation N-Queens.
- Giữ Fairy/AI Tutor ngoài phạm vi thay đổi.

## 6. Trạng thái

- **Đã triển khai trong nhánh rework:** batching scheduler, lỗi parent không tự hủy child, giữ tick backlog, loại bỏ hub/platform/house landmark, cập nhật tài liệu Multiple Drone/Tick và mở rộng workflow branch filter.
- **Chưa xác minh:** typecheck, unit test, lint, production build, browser smoke test và benchmark trình duyệt.
- **Chưa triển khai:** loại bỏ toàn bộ livestock/bee integration, Scarecrow/N-Queens, challenge progression và tái tổ chức toàn bộ tài liệu.
