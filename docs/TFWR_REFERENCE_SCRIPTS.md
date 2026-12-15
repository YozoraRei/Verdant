# Tài liệu tham khảo script từ The Farmer Was Replaced (TFWR)

> Mục đích: lưu các mẫu tư duy và cấu trúc automation để tham khảo khi phát triển gameplay/script cho Verdant.
>
> **Nguồn và giới hạn:** các tham chiếu code bên dưới là những save-script công khai do cộng đồng TFWR xây dựng, không phải source code nội bộ/chính thức của nhà phát triển game. Tài liệu này không sao chép nguyên văn các script đó; các ví dụ trong tài liệu được viết lại theo API và quy ước hiện tại của Verdant. Nếu cần phân tích source code chính thức của game, cần cung cấp source hợp pháp tương ứng.

## 1. Nguồn tham khảo

Repository cộng đồng [luki4fun/TheFarmerWasReplaced](https://github.com/luki4fun/TheFarmerWasReplaced) mô tả một bộ save-script thực tế, gồm chương trình chính và các helper dùng chung.

Các file đáng tham khảo:

| File trong repository | Kỹ thuật đáng tham khảo |
|---|---|
| [mainSunflowerSpeed.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/mainSunflowerSpeed.py) | Chia vùng làm việc thành nhiều khu vực; nhiều drone phụ trách các lượt trồng/thu hoạch khác nhau. |
| [mainCactusSolver.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/mainCactusSolver.py) | Chia hàng/cột cho worker; tổ chức công việc thành các phase; dùng `measure()` và `swap()` để sắp xếp cactus. |
| [mainMazeSolver.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/mainMazeSolver.py) | Điều phối nhiều drone tìm Treasure trong maze. |
| [commands.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/commands.py) | Tách thao tác di chuyển thành helper; chọn đường đi ngắn hơn trên bản đồ có wrap-around. |
| [search.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/search.py) | Tách logic tạo maze và tìm đường thành module riêng. |
| [README.md](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/README.md) | Mô tả cách tổ chức entry script và helper module. |

Đây là ví dụ từ cộng đồng, không khẳng định là cách triển khai duy nhất hoặc tối ưu nhất. Cần kiểm tra lại với phiên bản TFWR và phiên bản Verdant đang chạy.

## 2. Nguyên tắc khi chuyển mẫu sang Verdant

- Viết script theo tập lệnh mà Verdant thực sự hỗ trợ; không giả định toàn bộ Python standard library đều có sẵn.
- Kiểm tra unlock trước khi dùng API nâng cao. Multi-drone API của Verdant cần research tương ứng.
- Tọa độ farm của Verdant là zero-based: từ `0` đến `get_world_size() - 1`.
- Farm wrap-around ở biên; trong maze, tường có thể chặn di chuyển.
- Dùng `can_move(direction)` trước khi bước trong maze.
- `spawn_drone(function, *args)` truyền bản sao arguments cho drone con. Không thiết kế phối hợp dựa trên việc hai drone cùng sửa một biến Python mutable và mặc định rằng biến đó được chia sẻ.
- Giữ một vùng/hàng/cột riêng cho từng worker để giảm việc nhiều drone cùng xử lý một tile.
- Luôn `wait_for(handle)` với các worker cần hoàn thành trước khi chương trình chính kết thúc.
- Không dùng API TFWR nếu Verdant chưa có API tương đương. Đối chiếu [GAME_API.md](GAME_API.md) trước khi chạy.

## 3. Script mẫu: di chuyển đến tọa độ theo đường wrap-around ngắn

Ý tưởng được tham khảo từ helper di chuyển trong `commands.py`: so sánh số bước đi theo hai hướng và chọn hướng ngắn hơn. Đây là phiên bản viết lại cho tọa độ zero-based của Verdant.

```python
def move_x_to(target_x):
    size = get_world_size()
    current_x = get_pos_x()

    east_steps = (target_x - current_x) % size
    west_steps = (current_x - target_x) % size

    if east_steps <= west_steps:
        for i in range(east_steps):
            move(East)
    else:
        for i in range(west_steps):
            move(West)


def move_y_to(target_y):
    size = get_world_size()
    current_y = get_pos_y()

    north_steps = (target_y - current_y) % size
    south_steps = (current_y - target_y) % size

    if north_steps <= south_steps:
        for i in range(north_steps):
            move(North)
    else:
        for i in range(south_steps):
            move(South)


def move_to(x, y):
    move_x_to(x)
    move_y_to(y)
```

**Lưu ý:** helper này phù hợp với farm thông thường có wrap-around. Trong maze, đường đi ngắn nhất theo tọa độ có thể bị tường chặn; phải dùng thuật toán tìm đường dựa trên `can_move()`.

## 4. Script mẫu: quét một lượt farm

Mẫu tối giản để kiểm tra chu trình di chuyển và thu hoạch. Script không tự trồng lại cây; nó chỉ thu hoạch tile hiện tại nếu đã sẵn sàng.

```python
def harvest_sweep():
    size = get_world_size()

    for y in range(size):
        for x in range(size):
            move_to(x, y)
            if can_harvest():
                harvest()


harvest_sweep()
```

Có thể mở rộng hàm xử lý một tile thành chu trình `harvest -> chuẩn bị đất -> plant -> water`, nhưng phải kiểm tra loại cây, ground, inventory và unlock trước mỗi hành động.

## 5. Script mẫu: chia hàng cho nhiều drone

Đây là mẫu phân vùng công việc theo hàng, lấy cảm hứng từ cách chia stripe/row cho worker trong các script multi-drone của TFWR. Mỗi worker chỉ duyệt các hàng có chỉ số:

`worker_id, worker_id + worker_count, worker_id + 2 * worker_count, ...`

```python
def farm_assigned_rows(worker_id, worker_count):
    size = get_world_size()

    for y in range(worker_id, size, worker_count):
        for x in range(size):
            move_to(x, y)
            if can_harvest():
                harvest()


def worker_chain(worker_id, worker_count):
    next_handle = None

    # Tạo worker kế tiếp trước khi bắt đầu phần việc của mình.
    if worker_id + 1 < worker_count:
        next_handle = spawn_drone(
            worker_chain,
            worker_id + 1,
            worker_count
        )

    farm_assigned_rows(worker_id, worker_count)

    # Chờ nhánh worker kế tiếp hoàn thành.
    if next_handle is not None:
        wait_for(next_handle)


worker_chain(0, max_drones())
```

**Điều kiện và giới hạn:**

- Chỉ chạy khi đã mở khóa Multi-Drone.
- `max_drones()` tính cả drone gốc; worker chain không tạo nhiều hơn giới hạn này.
- Các worker bắt đầu từ vị trí spawn, vì vậy mỗi worker tự di chuyển tới hàng được giao.
- Mẫu này chỉ minh họa phân vùng và lifecycle. Nó chưa tự trồng lại cây, chưa phân phối tài nguyên đầu vào và chưa xử lý trường hợp một worker gặp lỗi.
- Cần kiểm thử với farm size và drone cap thực tế trước khi dùng làm script gameplay mặc định.

## 6. Các mẫu nâng cao nên nghiên cứu tiếp

### 6.1. Sunflower: chia khu vực và đồng bộ harvest

Script TFWR tham khảo chia các vùng/quadrant cho nhiều drone, sau đó đồng bộ thời điểm thu hoạch. Khi chuyển sang Verdant:

- Xác định vùng không chồng lấn cho từng drone.
- Tách hàm xử lý một tile khỏi hàm duyệt vùng.
- Đồng bộ trước bước harvest nếu cơ chế gameplay yêu cầu toàn bộ vùng đã trưởng thành.
- Đo hiệu quả bằng số tick và sản lượng, không chỉ bằng số lượng drone.

Nguồn: [mainSunflowerSpeed.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/mainSunflowerSpeed.py).

### 6.2. Cactus: nhiều phase và sắp xếp

Script tham khảo tổ chức công việc thành các phase riêng: trồng, chờ trưởng thành, sắp xếp theo hàng, rồi sắp xếp theo cột. Ý tưởng quan trọng là không trộn toàn bộ logic vào một vòng lặp lớn.

Verdant hiện có `measure()` và `swap(direction)`, nhưng phải xác minh quy tắc đo/sắp xếp, điều kiện swap và tick cost trong phiên bản hiện tại trước khi port thuật toán.

Nguồn: [mainCactusSolver.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/mainCactusSolver.py).

### 6.3. Maze: tách generator khỏi solver

Script tham khảo tách phần tạo maze và phần tìm Treasure thành helper riêng. Một số chiến lược có thể nghiên cứu:

- Greedy search dựa trên khoảng cách tới Treasure.
- DFS/BFS với tập visited.
- Nhiều drone tìm kiếm từ các điểm xuất phát khác nhau.

Với Verdant, cần dùng `measure()` để lấy tọa độ Treasure và `can_move()` để tránh tường. Không được giả định khoảng cách Manhattan luôn cho ra đường đi hợp lệ.

Nguồn: [mainMazeSolver.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/mainMazeSolver.py) và [search.py](https://github.com/luki4fun/TheFarmerWasReplaced/blob/master/search.py).

## 7. Checklist trước khi đưa script vào Verdant

- [ ] Mọi API trong script đều tồn tại trong [GAME_API.md](GAME_API.md).
- [ ] Các research/unlock cần thiết đã được xác định.
- [ ] Tọa độ zero-based được dùng nhất quán.
- [ ] Script xử lý wrap-around đúng; maze có kiểm tra tường.
- [ ] Mỗi drone có vùng làm việc rõ ràng, tránh xung đột không cần thiết.
- [ ] Arguments truyền sang drone con là dữ liệu có thể serialize.
- [ ] Worker được chờ bằng `wait_for()` khi cần đồng bộ.
- [ ] Có test nhỏ trên farm ít tile trước khi chạy vòng lặp dài.
- [ ] Đã đo tick, thời gian và sản lượng để so sánh phương án.

---

**Phạm vi tài liệu:** đây là tài liệu tham khảo kỹ thuật và các script mẫu độc lập cho Verdant. Không xem đây là bộ script TFWR chính thức, không xem các ví dụ là nội dung mission/lesson đã hoàn thiện, và không coi chúng là bằng chứng rằng mọi hành vi đã được kiểm thử trên runtime hiện tại.
