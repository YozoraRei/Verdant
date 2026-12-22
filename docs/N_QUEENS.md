# Bù nhìn (Scarecrow) và bài toán N-Queens

Cơ chế riêng của VERDANT, không thuộc The Farmer Was Replaced.

## Tóm tắt nhanh cho người học

N-Queens là bài toán đặt N quân hậu trên bàn cờ N×N sao cho không có hai quân nào cùng hàng, cùng cột hoặc cùng đường chéo. Trong VERDANT, quân hậu được thay bằng **bù nhìn**: người chơi gọi `scarecrow()` để đặt bù nhìn và dùng `n_queens_solved()` để kiểm tra lời giải. Vì vậy, khi giải thích N-Queens trong VERDANT, cần nối quy tắc không ăn nhau của bài toán với cơ chế đặt bù nhìn này — không nhầm `scarecrow()` thành một hàm giải N-Queens tự động.


## Game API

- `scarecrow()`: lần đầu gọi sẽ đặt một bù nhìn tại một ô ngẫu nhiên được game chọn; các lần gọi tiếp theo đặt bù nhìn tại ô hiện tại của drone. Trả về `False` nếu không thể đặt tại ô đích.
- `n_queens_solved()`: trả về `True` khi farm N×N có đúng N bù nhìn và không có hai bù nhìn nào cùng hàng, cột hoặc đường chéo.
- `get_world_size()`, `get_pos_x()`, `get_pos_y()`, `move(direction)`: lấy kích thước farm, vị trí drone và di chuyển.

Game API **không có hàm truy vấn tọa độ bù nhìn**; script bên dưới suy ra vị trí từ sản lượng.

## Sản lượng

Bù nhìn tăng sản lượng trên cùng hàng, cột hoặc đường chéo theo hệ số được tính từ khoảng cách. Ngoài các đường này, hệ số là 1×. Khi có nhiều bù nhìn cùng ảnh hưởng một ô, hệ thống sử dụng hệ số cao nhất, không cộng dồn. Cơ chế này độc lập với điều kiện hoàn thành câu đố.

## Điều kiện giải xong

Phải có đúng N bù nhìn trên farm N×N; không cặp nào được cùng hàng, cột hoặc đường chéo. Nếu đặt sai, dùng `clear()` để reset bàn cờ và bắt đầu lại.

## Cách script hoạt động

**Cách script tìm bù nhìn đầu tiên:** không có API đọc vị trí, nhưng cỏ nằm trên bù nhìn hoặc kề sát nó (vùng 3×3) cho 2 Hay thay vì 1. Script gọi `clear()` **trước** lần `scarecrow()` đầu tiên, dò bằng `harvest()` + `num_items(Items.Hay)`, giải phần còn lại bằng backtracking rồi đặt bù nhìn. Không cần nhập tọa độ thủ công.

**Yêu cầu:** farm N×N vừa `clear()`; đã mở khóa Senses, Grass, Expand và Megafarm. N = 2 và 3 không có lời giải (script thoát trước khi đặt bù nhìn). Không chạy drone khác cùng lúc, vì thu hoạch của chúng làm sai phép đo Hay.

**Giới hạn:** phương pháp dò dựa trên công thức sản lượng hiện tại trong `scarecrow.ts`; nếu công thức đổi thì phải cập nhật script. Script chia việc cho các drone phụ và chạy chúng lần lượt.

## Script mẫu

```python
# N-Queens: tự tìm bù nhìn đầu tiên rồi đặt các bù nhìn còn lại.
# scarecrow() lần đầu đặt ở ô ngẫu nhiên và không có API đọc vị trí, nhưng bù nhìn
# làm tăng sản lượng: cỏ cho 2 Hay (thay vì 1) nếu ô cỏ nằm trên chính bù nhìn
# hoặc kề sát nó (vùng 3x3).
# Việc được chia cho nhiều drone phụ chạy lần lượt.


def go_to(tx, ty):
    size = get_world_size()

    while get_pos_x() != tx:
        if (tx - get_pos_x()) % size <= size // 2:
            move(East)
        else:
            move(West)

    while get_pos_y() != ty:
        if (ty - get_pos_y()) % size <= size // 2:
            move(North)
        else:
            move(South)


def near(tile, other):
    return abs(tile[0] - other[0]) <= 1 and abs(tile[1] - other[1]) <= 1


def run_on_new_drone(job, arg):
    drone = spawn_drone(job, arg)
    if drone == None:
        raise RuntimeError("Không tạo được drone phụ.")
    return wait_for(drone)


def probe(tile):
    # True nếu bù nhìn nằm trong vùng 3x3 quanh ô này.
    go_to(tile[0], tile[1])
    before = num_items(Items.Hay)
    harvest()
    gained = num_items(Items.Hay) - before
    if gained != 1 and gained != 2:
        raise RuntimeError("Ô dò không có cỏ chín, hãy chạy lại script.")
    return gained == 2


def probe_points(size):
    # Các vùng 3x3 quanh những điểm này phủ kín một hàng (hoặc cột).
    points = list(range(1, size, 3))
    if size - 1 - points[-1] > 1:
        points.append(size - 1)
    return points


def scan_row(y):
    misses = []
    for x in probe_points(get_world_size()):
        if probe([x, y]):
            return [[x, y], misses]
        misses.append([x, y])
    return [None, misses]


def pin_down(found):
    size = get_world_size()
    hit = found[0]
    misses = found[1]
    candidates = []
    for x in range(max(0, hit[0] - 1), min(size, hit[0] + 2)):
        for y in range(max(0, hit[1] - 1), min(size, hit[1] + 2)):
            if not any(near([x, y], miss) for miss in misses):
                candidates.append([x, y])

    for x in range(max(0, hit[0] - 2), min(size, hit[0] + 3)):
        for y in range(max(0, hit[1] - 2), min(size, hit[1] + 3)):
            inside = [tile for tile in candidates if near(tile, [x, y])]
            # Chỉ dò ô nào giúp loại bớt ứng viên.
            if 0 < len(inside) < len(candidates):
                if probe([x, y]):
                    candidates = inside
                else:
                    candidates = [tile for tile in candidates if tile not in inside]

    if len(candidates) != 1:
        raise RuntimeError("Không xác định được vị trí bù nhìn đầu tiên.")
    return candidates[0]


def find_first_scarecrow():
    misses = []
    for y in probe_points(get_world_size()):
        found = run_on_new_drone(scan_row, y)
        misses.extend(found[1])
        if found[0] != None:
            return run_on_new_drone(pin_down, [found[0], misses])
    raise RuntimeError("Không tìm thấy bù nhìn đầu tiên.")


def open_columns(size, row, queens):
    return [
        x for x in range(size)
        if all(x != qx and abs(x - qx) != abs(row - qy) for qy, qx in queens.items())
    ]


def solve(size, queens):
    # Backtracking; queens là dict {hàng: cột}. Luôn xử lý hàng còn ít lựa chọn nhất
    # trước, nhờ vậy farm 32x32 vẫn giải nhanh.
    if len(queens) == size:
        return True

    best_row = None
    best_columns = None
    for row in range(size):
        if row in queens:
            continue
        columns = open_columns(size, row, queens)
        if len(columns) == 0:
            return False
        if best_columns == None or len(columns) < len(best_columns):
            best_row = row
            best_columns = columns

    for x in best_columns:
        queens[best_row] = x
        if solve(size, queens):
            return True
        del queens[best_row]

    return False


def place(tiles):
    for tile in tiles:
        go_to(tile[0], tile[1])
        if not scarecrow():
            raise RuntimeError("Không đặt được bù nhìn: ô đã có bù nhìn.")


def main():
    clear()  # Chỉ reset TRƯỚC bù nhìn đầu tiên.
    size = get_world_size()

    if size == 2 or size == 3:
        print("Farm", size, "x", size, "không có lời giải N-Queens.")
        return

    if not scarecrow():
        raise RuntimeError("Không đặt được bù nhìn đầu tiên.")

    if size > 1:
        first = find_first_scarecrow()
        queens = {first[1]: first[0]}
        if not solve(size, queens):
            raise RuntimeError("Không có lời giải với bù nhìn đầu tiên này.")

        tiles = [[queens[y], y] for y in range(size) if y != first[1]]
        for start in range(0, len(tiles), 8):
            run_on_new_drone(place, tiles[start:start + 8])

    if n_queens_solved():
        print("Đã giải xong N-Queens!")
    else:
        raise RuntimeError("Bàn cờ chưa hợp lệ.")


main()
```
