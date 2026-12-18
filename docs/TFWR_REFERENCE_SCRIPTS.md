# Thư viện script mẫu gameplay VERDANT

> **Nguồn chuẩn:** toàn bộ script trong tài liệu này được lấy từ bộ script người dùng cung cấp và đã chạy thử trực tiếp trong game. Mục đích là lưu lại hành vi mẫu để người chơi có thể tham khảo và kiểm thử lại. Không thay thế các script bằng ví dụ giả lập hoặc code viết lại theo giả định API.
>
> **Phạm vi:** đây là tài liệu script thực hành, không phải báo cáo xác nhận implementation của mọi API. Đặc biệt, phần Bone có sử dụng các API Dinosaur/Hat chưa được xác nhận trong Game API hiện tại; phần này được đưa vào để kiểm thử, không hàm ý game đã hỗ trợ.

## Danh sách

1. [Maze](#1-maze)
2. [Carrot](#2-carrot)
3. [Pumpkin](#3-pumpkin)
4. [Cactus](#4-cactus)
5. [Tree](#5-tree)
6. [Hay](#6-hay)
7. [Bone — chờ xác minh API](#7-bone)
8. [Sunflower](#8-sunflower)
9. [N-Queens — mẫu bổ sung](#9-n-queens)

---

## 1. Maze

**Mục tiêu:** tạo maze 4×4 tại gốc, triển khai drone phụ trên lưới farm để thu hoạch Treasure, và để drone chính liên tục kiểm tra/tạo maze mới tại (0, 0).

**Cơ chế đáng chú ý:** kích thước lưới drone được giới hạn bởi cả `max_drones()` và kích thước farm; drone phụ chỉ harvest khi đứng trên `Entities.Treasure`.

```python
MAZE_SIZE = 4
SUBSTANCE = MAZE_SIZE * 2**(num_unlocked(Unlocks.Mazes) - 1)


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


def get_grid_n():
    total_drones = max_drones()
    world_size = get_world_size()

    n = 1
    while (n + 1) * (n + 1) <= total_drones and (n + 1) <= world_size:
        n += 1
    return n


def clone_harvest_loop():
    # Drone phụ chỉ thu hoạch khi ô bên dưới đúng là Entities.Treasure
    while True:
        if get_entity_type() == Entities.Treasure:
            harvest()


def create_maze_4x4_at_origin():
    # Bước 3: Drone gốc về (0, 0), kiểm tra Treasure rồi tạo maze 4x4 nếu chưa là Hedge
    go_to(0, 0)

    if get_entity_type() == Entities.Treasure:
        harvest()

    if get_entity_type() != Entities.Hedge:
        if get_ground_type() != Grounds.Grassland:
            till()
        plant(Entities.Bush)
        use_item(Items.Weird_Substance, SUBSTANCE)


def run():
    clear()

    # Bước 1: Lấy (0, 0) làm điểm gốc, chỉ drone gốc ở đây
    go_to(0, 0)
    n = get_grid_n()

    # Bước 2: Di chuyển tạo lưới n x n, drone clone chỉ harvest khi gặp Treasure, không spawn ở (0, 0)
    for x in range(n):
        for y in range(n):
            go_to(x, y)

            if (x != 0 or y != 0) and num_drones() < max_drones():
                spawn_drone(clone_harvest_loop)

    # Bước 3: Drone gốc quay về (0, 0) và lặp lại chu trình kiểm tra / tạo maze 4x4
    while True:
        create_maze_4x4_at_origin()


run()
```

## 2. Carrot

**Mục tiêu:** trồng và thu hoạch Carrot trên toàn farm, chia các hàng cho tối đa số drone hiện có. Có thể bật/tắt tưới nước và phân bón qua hai hằng cấu hình.

**Cơ chế đáng chú ý:** lượt đầu chuẩn bị đất và trồng; vòng lặp sau chờ cây ở vị trí gốc thu hoạch được rồi dispatch lại toàn bộ hàng.

```python
USE_WATER = True       # Bật tưới nước nếu có Items.Water
USE_FERTILIZER = True  # Bật bón phân nếu có Items.Fertilizer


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


def boost_growth_if_needed():
    if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:
        use_item(Items.Water)

    if USE_FERTILIZER and num_items(Items.Fertilizer) > 0:
        use_item(Items.Fertilizer)


def harvest_and_plant_row(y):
    size = get_world_size()
    go_to(0, y)

    for x in range(size):
        # Thu hoạch cây cũ nếu đã chín hoặc khác loại
        if get_entity_type() != None:
            if can_harvest() or get_entity_type() != Entities.Carrot:
                harvest()

        # Đảm bảo ô là đất trồng (Soil)
        if get_ground_type() != Grounds.Soil:
            till()

        # Trồng cà rốt nếu ô đang trống
        if get_entity_type() == None:
            plant(Entities.Carrot)
            boost_growth_if_needed()

        if x < size - 1:
            move(East)


def harvest_only_row(y):
    size = get_world_size()
    go_to(0, y)

    for x in range(size):
        if can_harvest():
            harvest()
        if x < size - 1:
            move(East)


def dispatch_rows(row_indices, worker_fn):
    total = len(row_indices)
    if total == 0:
        return

    max_d = max_drones()
    slots = min(max_d, total)
    chunks = []

    for s in range(slots):
        chunks.append([])

    for i in range(total):
        chunks[i % slots].append(row_indices[i])

    for s in range(1, slots):
        if num_drones() < max_d and len(chunks[s]) > 0:
            def make_job(my_rows):
                def job():
                    for r in my_rows:
                        worker_fn(r)
                return job

            spawn_drone(make_job(chunks[s]))

    for r in chunks[0]:
        worker_fn(r)

    while num_drones() > 1:
        pass


def run_best_carrot_16_drones():
    size = get_world_size()
    rows = []
    for y in range(size):
        rows.append(y)

    # Lượt đầu: cày đất và trồng toàn bộ hàng
    dispatch_rows(rows, harvest_and_plant_row)

    # Vòng lặp chính: đợi chín -> thu hoạch & trồng lại ngay
    while True:
        go_to(0, 0)
        while not can_harvest():
            if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:
                use_item(Items.Water)

        dispatch_rows(rows, harvest_and_plant_row)


run_best_carrot_16_drones()
```

## 3. Pumpkin

**Mục tiêu:** duy trì Pumpkin trên toàn farm, chạy xử lý theo hàng bằng nhiều drone và chỉ thu hoạch cụm mega pumpkin khi hai đầu cụm có cùng ID đo được.

```python
USE_WATER = True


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


def run_rows(rows, fn):
    max_d = max_drones()
    slots = min(max_d, len(rows))
    chunks = []

    for _ in range(slots):
        chunks.append([])

    for i in range(len(rows)):
        chunks[i % slots].append(rows[i])

    for s in range(1, slots):
        if chunks[s] and num_drones() < max_d:
            def make_job(my_rows):
                def job():
                    for r in my_rows:
                        fn(r)
                return job

            spawn_drone(make_job(chunks[s]))

    for r in chunks[0]:
        fn(r)

    while num_drones() > 1:
        pass


def plant_and_fix_row(y):
    size = get_world_size()
    go_to(0, y)

    for x in range(size):
        ent = get_entity_type()

        if ent != Entities.Pumpkin:
            if ent != None:
                harvest()
            if get_ground_type() != Grounds.Soil:
                till()
            plant(Entities.Pumpkin)

        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:
            use_item(Items.Water)

        if x < size - 1:
            move(East)


def try_harvest_mega(size):
    go_to(0, 0)
    if get_entity_type() != Entities.Pumpkin or not can_harvest():
        return False

    id_start = measure()

    go_to(size - 1, size - 1)
    if get_entity_type() != Entities.Pumpkin or not can_harvest():
        return False

    id_end = measure()

    if id_start != None and id_start == id_end:
        go_to(0, 0)
        harvest()
        return True

    return False


def main():
    size = get_world_size()
    rows = []
    for y in range(size):
        rows.append(y)

    while True:
        run_rows(rows, plant_and_fix_row)
        try_harvest_mega(size)


main()
```

## 4. Cactus

**Mục tiêu:** trồng Cactus trên toàn farm, sắp xếp tăng dần từng hàng theo hướng Đông, sau đó từng cột theo hướng Bắc; cuối cùng chờ và thu hoạch cụm đã sắp xếp.

```python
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


def prep_and_plant_row(y):
    # Cày đất nếu cần và trồng Cactus trên toàn bộ hàng y
    size = get_world_size()
    go_to(0, y)
    for x in range(size):
        if get_ground_type() != Grounds.Soil:
            till()
        if get_entity_type() != Entities.Cactus:
            if get_entity_type() != None:
                harvest()
            plant(Entities.Cactus)
        if x < size - 1:
            move(East)


def sort_row_east(y):
    # Sắp xếp tăng dần từ Tây sang Đông trên hàng y (dùng cocktail/bubble gọn)
    size = get_world_size()
    swapped = True
    while swapped:
        swapped = False
        go_to(0, y)
        for x in range(size - 1):
            while not can_harvest():
                pass
            here = measure()
            there = measure(East)
            if there != None and here != None and here > there:
                swap(East)
                swapped = True
            move(East)


def sort_col_north(x):
    # Sắp xếp tăng dần từ Nam lên Bắc trên cột x
    size = get_world_size()
    swapped = True
    while swapped:
        swapped = False
        go_to(x, 0)
        for y in range(size - 1):
            while not can_harvest():
                pass
            here = measure()
            there = measure(North)
            if there != None and here != None and here > there:
                swap(North)
                swapped = True
            move(North)


def assign_items_to_16_drones(indices, worker_fn):
    # Chia danh sách chỉ số hàng/cột cho tối đa 16 drone (drone chính + tối đa 15 clone)
    size = len(indices)
    if size == 0:
        return

    max_d = max_drones()
    slots = min(max_d, size)
    chunks = []

    for s in range(slots):
        chunks.append([])

    for i in range(size):
        chunks[i % slots].append(indices[i])

    # Spawn drone phụ cho các nhóm từ 1..slots-1
    for s in range(1, slots):
        if num_drones() < max_d and len(chunks[s]) > 0:
            def make_job(my_list):
                def job():
                    for idx in my_list:
                        worker_fn(idx)
                return job

            spawn_drone(make_job(chunks[s]))

    # Drone chính làm nhóm 0
    for idx in chunks[0]:
        worker_fn(idx)

    # Chờ tất cả drone phụ hoàn tất lượt hiện tại trước khi sang pha tiếp theo
    while num_drones() > 1:
        pass


def run_fast_cactus_16_drones():
    size = get_world_size()
    rows = []
    cols = []

    for i in range(size):
        rows.append(i)
        cols.append(i)

    while True:
        # 1. Trồng xương rồng song song theo từng hàng
        assign_items_to_16_drones(rows, prep_and_plant_row)

        # 2. Sắp xếp từng hàng theo chiều Đông (để mọi drone hoàn tất trước khi xếp cột)
        assign_items_to_16_drones(rows, sort_row_east)

        # 3. Sắp xếp từng cột theo chiều Bắc
        assign_items_to_16_drones(cols, sort_col_north)

        # 4. Về (0, 0) đợi chín hẳn và thu hoạch trọn cụm đã xếp
        go_to(0, 0)
        while not can_harvest():
            pass
        harvest()


run_fast_cactus_16_drones()
```

## 5. Tree

**Mục tiêu:** trồng xen kẽ Tree và Bush theo ô bàn cờ để tránh Tree kề nhau, sau đó thu hoạch và trồng lại liên tục theo hàng, phân phối công việc cho nhiều drone.

```python
USE_WATER = True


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


def run_rows(rows, fn):
    max_d = max_drones()
    slots = min(max_d, len(rows))
    chunks = []

    for _ in range(slots):
        chunks.append([])

    for i in range(len(rows)):
        chunks[i % slots].append(rows[i])

    for s in range(1, slots):
        if chunks[s] and num_drones() < max_d:
            def make_job(my_rows):
                def job():
                    for r in my_rows:
                        fn(r)
                return job

            spawn_drone(make_job(chunks[s]))

    for r in chunks[0]:
        fn(r)

    while num_drones() > 1:
        pass


def wood_row_worker(y):
    size = get_world_size()
    go_to(0, y)

    for x in range(size):
        if can_harvest():
            harvest()

        # Trồng Tree xen kẽ (x + y chẵn) để tránh kề nhau, còn lại trồng Bush
        target_plant = Entities.Tree
        if (x + y) % 2 != 0:
            target_plant = Entities.Bush

        if get_entity_type() != target_plant:
            if get_entity_type() != None:
                harvest()
            plant(target_plant)

        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:
            use_item(Items.Water)

        if x < size - 1:
            move(East)


def main():
    size = get_world_size()
    rows = []
    for y in range(size):
        rows.append(y)

    while True:
        run_rows(rows, wood_row_worker)


main()
```

## 6. Hay

**Mục tiêu:** thu hoạch các entity đã chín trên toàn farm. Có thể chọn trồng lại chính loại vừa thu hoạch và bật/tắt tưới nước.

**Lưu ý:** script xử lý riêng `Entities.Dead_Pumpkin`; không coi bí ngô chết là cây có thể harvest theo điều kiện trưởng thành thông thường.

```python
REPLANT_SAME = False   # True: trồng lại đúng loại cây vừa thu hoạch; False: chỉ thu hoạch
USE_WATER = False      # True: tưới nước khi độ ẩm thấp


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


def run_rows(rows, fn):
    max_d = max_drones()
    slots = min(max_d, len(rows))
    chunks = []

    for _ in range(slots):
        chunks.append([])

    for i in range(len(rows)):
        chunks[i % slots].append(rows[i])

    for s in range(1, slots):
        if chunks[s] and num_drones() < max_d:
            def make_job(my_rows):
                def job():
                    for r in my_rows:
                        fn(r)
                return job

            spawn_drone(make_job(chunks[s]))

    for r in chunks[0]:
        fn(r)

    while num_drones() > 1:
        pass


def smart_harvest_row(y):
    size = get_world_size()
    go_to(0, y)

    for x in range(size):
        ent = get_entity_type()

        # Dọn bí ngô chết để không kẹt ô
        if ent == Entities.Dead_Pumpkin:
            harvest()
            if REPLANT_SAME:
                plant(Entities.Pumpkin)

        # Chỉ thu hoạch khi cây đã chín hẳn
        elif ent != None and can_harvest():
            harvest()
            if REPLANT_SAME and ent != Entities.Treasure:
                plant(ent)

        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:
            use_item(Items.Water)

        if x < size - 1:
            move(East)


def main():
    size = get_world_size()
    rows = []
    for y in range(size):
        rows.append(y)

    while True:
        run_rows(rows, smart_harvest_row)


main()
```

## 7. Bone

**Mục tiêu:** đội Dinosaur Hat, đi theo chu trình Hamiltonian ăn táo, rồi đổi sang Straw Hat để đổi đuôi thành Bone.

**Lưu ý:** xem `change_hat()` trong `GAME_API.md`. `set_world_size()` chưa có, nhưng farm 32×32 có cạnh chẵn nên không gọi tới. Khi còn 1–63 Cactus, script không mua được táo và sẽ đi vòng đến khi bạn bấm Stop.

```python
MAX_TAIL_STEPS = 250  # Điều chỉnh giới hạn số táo ăn mỗi lượt trước khi quy đổi xương


def ensure_even_size():
    size = get_world_size()
    if size % 2 != 0:
        set_world_size(size - 1)
        size = get_world_size()
    return size


def step_hamiltonian(size):
    x = get_pos_x()
    y = get_pos_y()

    # Hàng đáy y = 0: đi sang West về (0, 0), riêng tại (0, 0) đi North lên cột 0
    if y == 0:
        if x == 0:
            return move(North)
        return move(West)

    # Cột cuối cùng (x = size - 1): đi xuống South tới y = 0
    if x == size - 1:
        return move(South)

    # Các cột chẵn (x % 2 == 0): đi lên North tới y = size - 1, chạm đỉnh thì sang East
    if x % 2 == 0:
        if y < size - 1:
            return move(North)
        return move(East)

    # Các cột lẻ (x % 2 == 1): đi xuống South tới y = 1, chạm đáy (y = 1) thì sang East
    if y > 1:
        return move(South)
    return move(East)


def claim_bones():
    # Tháo mũ khủng long để quy đổi độ dài đuôi n thành n^2 Items.Bone
    change_hat(Hats.Straw_Hat)


def farm_bones_loop():
    if num_items(Items.Cactus) <= 0:
        return

    clear()
    size = ensure_even_size()
    change_hat(Hats.Dinosaur_Hat)

    eaten = 0
    while eaten < MAX_TAIL_STEPS:
        # Đọc tọa độ táo kế tiếp nếu có trước khi di chuyển
        apple_pos = measure()
        before_x = get_pos_x()
        before_y = get_pos_y()

        moved = step_hamiltonian(size)
        if not moved:
            # Bị chặn đường (thường do đuôi đã lấp kín hoặc sát mép) -> quy đổi xương ngay
            break

        # Nếu trước khi bước có táo hoặc tọa độ thay đổi sau khi ăn táo
        if apple_pos != None and (get_pos_x() != before_x or get_pos_y() != before_y):
            eaten += 1

    claim_bones()


def main():
    while True:
        if num_items(Items.Cactus) > 0:
            farm_bones_loop()


main()
```

## 8. Sunflower

**Mục tiêu:** trồng Sunflower toàn farm, ưu tiên thu hoạch các cây chín có số cánh đạt ngưỡng để nhận Power, sau đó thu hoạch và trồng lại phần còn lại.

```python
USE_WATER = True      # Tưới nước để hướng dương lớn nhanh hơn
MIN_HIGH_PETALS = 12  # Ngưỡng số cánh cao để ưu tiên thu hoạch trước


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


def run_rows(rows, fn):
    max_d = max_drones()
    slots = min(max_d, len(rows))
    chunks = []

    for s in range(slots):
        chunks.append([])

    for i in range(len(rows)):
        chunks[i % slots].append(rows[i])

    for s in range(1, slots):
        if chunks[s] and num_drones() < max_d:
            def make_job(my_rows):
                def job():
                    for r in my_rows:
                        fn(r)
                return job

            spawn_drone(make_job(chunks[s]))

    for r in chunks[0]:
        fn(r)

    while num_drones() > 1:
        pass


def plant_sunflower_row(y):
    size = get_world_size()
    go_to(0, y)

    for x in range(size):
        ent = get_entity_type()
        if ent != None and ent != Entities.Sunflower:
            harvest()
            ent = None

        if get_ground_type() != Grounds.Soil:
            till()

        if ent == None:
            plant(Entities.Sunflower)

        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:
            use_item(Items.Water)

        if x < size - 1:
            move(East)


def harvest_high_petals_row(y):
    # Thu hoạch trước các cây chín có số cánh cao để ăn thưởng Power
    size = get_world_size()
    go_to(0, y)

    for x in range(size):
        if get_entity_type() == Entities.Sunflower and can_harvest():
            petals = measure()
            if petals != None and petals >= MIN_HIGH_PETALS:
                harvest()
                plant(Entities.Sunflower)

        if x < size - 1:
            move(East)


def harvest_and_replant_row(y):
    # Thu hoạch toàn bộ phần còn lại đã chín và trồng lại ngay
    size = get_world_size()
    go_to(0, y)

    for x in range(size):
        if get_entity_type() == Entities.Sunflower and can_harvest():
            harvest()
            plant(Entities.Sunflower)

        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:
            use_item(Items.Water)

        if x < size - 1:
            move(East)


def main():
    size = get_world_size()
    rows = []
    for y in range(size):
        rows.append(y)

    # Trồng lượt đầu trên toàn bản đồ
    run_rows(rows, plant_sunflower_row)

    while True:
        # Đợi hướng dương chín
        go_to(0, 0)
        while not can_harvest():
            if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:
                use_item(Items.Water)

        # Ưu tiên thu hoạch bông nhiều cánh trước, rồi thu hoạch hết & trồng lại
        run_rows(rows, harvest_high_petals_row)
        run_rows(rows, harvest_and_replant_row)


main()
```

## 9. N-Queens

**Mục tiêu:** đặt đúng N bù nhìn trên farm N×N, không có hai bù nhìn nào cùng hàng, cột hoặc đường chéo.

**Cách script tìm bù nhìn đầu tiên:** không có API đọc vị trí, nhưng cỏ nằm trên bù nhìn hoặc kề sát nó (vùng 3×3) cho 2 Hay thay vì 1. Script gọi `clear()` **trước** lần `scarecrow()` đầu tiên, dò bằng `harvest()` + `num_items(Items.Hay)`, giải phần còn lại bằng backtracking rồi đặt bù nhìn. Không cần nhập tọa độ thủ công.

**Yêu cầu:** farm N×N vừa `clear()`; đã mở khóa Senses, Grass, Expand và Megafarm. N = 2 và 3 không có lời giải (script thoát trước khi đặt bù nhìn). Không chạy drone khác cùng lúc, vì thu hoạch của chúng làm sai phép đo Hay.

**Giới hạn:** phương pháp dò dựa trên công thức sản lượng hiện tại trong `scarecrow.ts`; nếu công thức đổi thì phải cập nhật script. Script chia việc cho các drone phụ và chạy chúng lần lượt.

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

---

## Ghi chú kiểm thử và tương thích

- Các script Maze, Carrot, Pumpkin, Cactus, Tree, Hay và Sunflower được giữ theo nội dung script mẫu đã cung cấp; phần mô tả không thay đổi thuật toán.
- Script N-Queens được kiểm thử bằng test tự động trên runtime Pyodide (`python-cooperative.test.ts`), chưa chạy thử trên trình duyệt.
- Script Bone được giữ như một mẫu thử nghiệm riêng. Các API Dinosaur/Hat/world-size trong đó chưa được xác nhận; không xem nội dung này là bằng chứng implementation.
- Các script sử dụng vòng lặp vô hạn ở nhiều phần. Dừng run theo cơ chế giao diện game khi cần.
