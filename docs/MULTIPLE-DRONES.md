# Multiple Drone — Mô hình thực thi

## API phía người chơi

Các API Multiple Drone hiện được khai báo trong Game API Registry:

- `spawn_drone(function, *args)`: tạo Drone con tại vị trí hiện tại và trả về handle hoặc `None` khi đạt giới hạn.
- `num_drones()`: số Drone còn hoạt động.
- `max_drones()`: giới hạn tổng số Drone.
- `has_finished(handle)`: kiểm tra trạng thái hoàn tất.
- `wait_for(handle)`: chỉ tạm dừng task gọi hàm cho tới khi task đích kết thúc.
- `get_drone_position(handle)`, `get_drone_pos_x(handle)`, `get_drone_pos_y(handle)`: đọc vị trí logic của Drone.

Ví dụ:

```python
def harvest_column():
    for _ in range(get_world_size()):
        if can_harvest():
            harvest()
        move(North)

worker = spawn_drone(harvest_column)
if worker is not None:
    wait_for(worker)
```

Người chơi viết Python đồng bộ thông thường; không cần `async def` hoặc `await`.

## Runtime model

### Normal Run

- Một Pyodide Worker và một Python interpreter phục vụ root Drone cùng các Drone con.
- Mỗi Drone được biểu diễn bởi một continuation/generator riêng. Frame của function, tham số và local variables thuộc task tương ứng.
- Các task vẫn nằm trong **cùng Python interpreter**. Module globals và namespace cấp module được chia sẻ; đây không phải các Python process hoặc interpreter độc lập.
- Game API call được biến đổi thành continuation. Khi task chờ API, scheduler có thể chạy task khác đang ở trạng thái ready.
- Game Core trên main thread giữ quyền sở hữu FarmState, ProgressionState, Drone controllers, validation và commit.
- Giới hạn hiện tại là 8 Drone tổng cộng, bao gồm root Drone.

### Step mode compatibility path

Step mode vẫn dùng runtime Worker-per-Drone cũ với RPC dựa trên SharedArrayBuffer. Giới hạn tổng hiện tại là 3 Drone. Path này có semantics sao chép arguments/globals và hạn chế với Python object không serialize được; không được xem là tương đương Normal Run.

## Scheduler và thứ tự action

- Ready queue chạy theo FIFO; mỗi Worker turn xử lý tối đa 32 continuation steps rồi nhường event loop.
- Batch scheduling giảm số lần lên lịch timer so với cách yield một timer cho mỗi checkpoint.
- Game API requests được xếp hàng FIFO và dispatch tuần tự. Đây là lựa chọn bảo toàn thứ tự commit lên shared FarmState; không phải bằng chứng rằng action animations có thể chạy song song an toàn.
- Trong khi một API request đang chờ, scheduler vẫn có thể tiến triển các task ready khác.
- `wait_for` chỉ đăng ký dependency của caller; task không liên quan vẫn tiếp tục.
- Vòng lặp `for`/`while` có checkpoint do compiler chèn. Một biểu thức đồng bộ nặng hoặc native Python operation vẫn có thể chiếm Worker cho tới khi trả về; cooperative scheduling không phải hard preemption.

## Lỗi, hủy và reset

- Lỗi của một Drone đánh dấu task đó là failed; không tự động hủy sibling hoặc descendant.
- Task đang `wait_for` một Drone bị lỗi sẽ nhận lỗi từ dependency đó.
- Nếu `wait_for` tạo dependency cycle, scheduler hủy task đích tham gia cycle và làm caller fail; không hủy toàn bộ descendants không liên quan.
- Stop toàn cục gửi cancellation tới scheduler và các request đang chờ.
- Reset phải kết thúc Run cũ, dọn task/abort controller và không cho action cũ commit vào world mới.
- Child task tiếp tục tồn tại sau khi function cha kết thúc hoặc lỗi; quan hệ parent-child dùng để theo dõi nguồn gốc, không đồng nghĩa với quyền sở hữu vòng đời.

## Cô lập bộ nhớ — điều đã và chưa được xác minh

| Phạm vi | Normal Run |
|---|---|
| Local variables / function frame | Riêng theo generator task |
| Task ID, trạng thái, AbortSignal | Riêng theo task |
| Python interpreter / heap | Dùng chung |
| Module globals | Dùng chung |
| FarmState / inventory / progression | Dùng chung, Game Core authoritative |
| Drone position/controller | Riêng theo Drone |

Vì vậy, không mô tả Multiple Drone của Normal Run là các Python memory spaces độc lập. Điều đã triển khai là task/frame isolation trong một interpreter dùng chung.

## Khác biệt và giới hạn so với TFWR

- Đây là cooperative scheduler trên một Worker, không phải OS threads.
- API dispatch vẫn tuần tự để giữ commit order.
- Drone không có tile collision lock hoặc path reservation; chương trình người chơi phải tự phối hợp khi ghi vào cùng plot.
- Compiler chỉ hỗ trợ subset Python được tài liệu hóa; dynamic metaprogramming và một số biểu thức có suspension chưa được hỗ trợ.
- Step mode vẫn là compatibility path với semantics khác Normal Run.

## Verification status

- Scheduler unit tests kiểm tra spawn, wait, giới hạn fleet, hủy khi spawn đang chờ, dependency cycle và child task sống sót sau lỗi của parent.
- Bổ sung test xác nhận child vẫn hoàn tất khi parent lỗi.
- Cần chạy test suite, typecheck, lint, build và browser smoke test trước khi đánh dấu runtime đã verified.
