# Bù nhìn (Scarecrow) và bài toán N-Queens

Cơ chế riêng của VERDANT, không thuộc The Farmer Was Replaced.

## Game API

- `scarecrow()`: lần đầu gọi sẽ đặt một bù nhìn tại một ô ngẫu nhiên được game chọn; các lần gọi tiếp theo đặt bù nhìn tại ô hiện tại của drone. Trả về `False` nếu không thể đặt tại ô đích.
- `n_queens_solved()`: trả về `True` khi farm N×N có đúng N bù nhìn và không có hai bù nhìn nào cùng hàng, cột hoặc đường chéo.
- `get_world_size()`, `get_pos_x()`, `get_pos_y()`, `move(direction)`: lấy kích thước farm, vị trí drone và di chuyển.

Game API hiện tại **không có hàm truy vấn tọa độ của các bù nhìn đã đặt**. Vì vậy, sau lần gọi đầu tiên tạo bù nhìn ngẫu nhiên, người chơi cần đọc tọa độ ô đó trên bàn cờ và nhập thủ công vào script. Không nên giả định có thể suy ra vị trí ngẫu nhiên bằng code.

## Sản lượng

Bù nhìn tăng sản lượng trên cùng hàng, cột hoặc đường chéo theo hệ số được tính từ khoảng cách. Ngoài các đường này, hệ số là 1×. Khi có nhiều bù nhìn cùng ảnh hưởng một ô, hệ thống sử dụng hệ số cao nhất, không cộng dồn. Cơ chế này độc lập với điều kiện hoàn thành câu đố.

## Điều kiện giải xong

Phải có đúng N bù nhìn trên farm N×N; không cặp nào được cùng hàng, cột hoặc đường chéo. Nếu đặt sai, dùng `clear()` để reset bàn cờ và bắt đầu lại.

## Quy trình chạy script

1. Chạy riêng `clear()` rồi `scarecrow()` đúng một lần.
2. Quan sát tọa độ bù nhìn vừa được đặt và điền vào `FIRST_X`, `FIRST_Y`.
3. Chạy script solver bên dưới. Không chạy lại bước khởi tạo và không gọi `clear()` trước solver.
4. Script dùng backtracking theo từng hàng để tìm vị trí còn lại, sau đó di chuyển drone và đặt các bù nhìn.
5. Kiểm tra kết quả bằng `n_queens_solved()`.

## Script mẫu

```python
FIRST_X = 0  # Thay bằng tọa độ X của bù nhìn được tạo ở bước khởi tạo
FIRST_Y = 0  # Thay bằng tọa độ Y của bù nhìn được tạo ở bước khởi tạo


def go_to(tx, ty):
    size = get_world_size()

    while get_pos_x() != tx:
        dx = (tx - get_pos_x()) % size
        if dx <= size // 2:
            move(East)
        else:
            move(West)

    while get_pos_y() != ty:
        dy = (ty - get_pos_y()) % size
        if dy <= size // 2:
            move(North)
        else:
            move(South)


def safe_position(placed, x, y):
    for queen in placed:
        qx = queen[0]
        qy = queen[1]

        if qx == x:
            return False
        if qy == y:
            return False
        if abs(qx - x) == abs(qy - y):
            return False

    return True


def solve_rows(size, row, placed, solution):
    if row >= size:
        return True

    # Hàng đã có bù nhìn đầu tiên thì giữ nguyên và chuyển sang hàng tiếp theo.
    if row == FIRST_Y:
        return solve_rows(size, row + 1, placed, solution)

    for x in range(size):
        if safe_position(placed, x, row):
            placed.append([x, row])
            solution.append([x, row])

            if solve_rows(size, row + 1, placed, solution):
                return True

            solution.pop()
            placed.pop()

    return False


def main():
    size = get_world_size()

    if FIRST_X < 0 or FIRST_X >= size or FIRST_Y < 0 or FIRST_Y >= size:
        return

    placed = [[FIRST_X, FIRST_Y]]
    solution = []

    if not solve_rows(size, 0, placed, solution):
        return

    for position in solution:
        go_to(position[0], position[1])
        scarecrow()

    go_to(0, 0)

    if n_queens_solved():
        return


main()
```

**Giới hạn đã biết:** do không có API đọc vị trí bù nhìn, script yêu cầu nhập thủ công tọa độ bù nhìn đầu tiên. Nếu kết quả `n_queens_solved()` là `False`, kiểm tra lại tọa độ đã nhập và trạng thái farm. Script này là mẫu thực hành; chưa được xác nhận bằng một lần chạy end-to-end trong game.
