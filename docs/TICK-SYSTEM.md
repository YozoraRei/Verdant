# Hệ thống Tick của VERDANT

## Hai bộ đếm độc lập

VERDANT tách thời gian mô phỏng tự động khỏi chi phí thực thi Python/Game API.

- **World tick:** một bước mô phỏng cố định, 20 TPS (50 ms/tick).
- **Execution units:** chi phí được tính khi gọi Game API. Action thành công mặc định tiêu thụ 200 units; action thất bại và query không miễn phí tiêu thụ 1 unit; query miễn phí tiêu thụ 0.

`get_tick_count()` báo execution units của Run hiện tại. `get_time()` báo thời gian thế giới tính từ `worldTicks / 20`. Hai bộ đếm không thay thế nhau.

## Đồng hồ mô phỏng

`WorldTickController` nhận elapsed time từ `requestAnimationFrame`, tích lũy thời gian và phát các bước 50 ms cố định. Mỗi bước gọi `FarmState.advanceRealtimeTick()`.

Số tick xử lý trong một frame bị giới hạn để tránh chặn giao diện. **Phần thời gian chưa xử lý được giữ lại trong accumulator**, không bị loại bỏ khi frame chậm. Các frame tiếp theo có thể xử lý phần backlog này. Vì vậy, tốc độ render không làm mất tick mô phỏng; nó chỉ ảnh hưởng thời điểm backlog được xử lý.

Khi tab bị ẩn, chủ sở hữu đồng hồ reset accumulator. VERDANT không mô phỏng thời gian offline khi người chơi quay lại tab. Đây là quyết định vòng đời ứng dụng, không phải kết quả của tốc độ animation. API clear() reset world và Run counter; chính lệnh clear vẫn tiêu thụ 200 execution units như một action thành công.

## Mô phỏng theo tick

Các hệ thống tự động lưu thời lượng bằng world ticks, không tự tạo timer theo giây:

- tăng trưởng cây trồng, phân bón và bonus tăng trưởng;
- suy giảm nước và thu nhập thụ động;
- autonomous bee movement, flower pollination, beehive honey production and their tick-based timers; livestock simulation is legacy/future scope and is not exposed by the active player APIs.

Các giá trị thời gian hiển thị có thể đổi tick thành giây, nhưng không được dùng làm nguồn trạng thái mô phỏng.

## Execution units và Power

Execution units được tính riêng trong `FarmState.executionTick`. Chúng không tự tăng world tick. Power tiêu thụ dựa trên execution units (6.000 units/Power) và tăng tốc animation của action lên 2× trong khi còn Power. Research Speed tăng tốc movement/action animation lên 1,5×; hai hệ số nhân với nhau. Đây là pacing hình ảnh/thực thi phía client, không thay đổi world tick 20 TPS.

## Thứ tự action và animation

Game Core là nơi duy nhất xác thực và commit action. Trình tự hiện tại:

1. tìm API và kiểm tra unlock;
2. parse/validate tham số;
3. trừ Run budget;
4. thực thi handler và commit state;
5. tính execution units;
6. thông báo commit listeners;
7. phát animation nếu action có effect.

State đã được commit trước khi animation hoàn tất. Animation chỉ trình bày kết quả, không quyết định kết quả mô phỏng.

## Giới hạn đã biết

- World tick vẫn được cấp bởi vòng lặp render; khi tab ẩn, đồng hồ được reset và không chạy offline.
- Catch-up được giới hạn theo frame để giữ UI responsive; backlog được xử lý dần sau khi ứng dụng hoạt động trở lại.
- Chưa có benchmark trình duyệt chứng minh độ trễ end-to-end dưới tải nhiều Drone.
- Các rule nông trại vẫn cần scenario tests để xác minh parity với TFWR.

## Kiểm thử

`world-tick-controller.test.ts` kiểm tra việc giữ lại tick khi frame bị trễ và reset khi thế giới được pause rõ ràng. `farm-state` tests cần tiếp tục kiểm chứng kết quả của cùng một chuỗi tick với cùng seed.
