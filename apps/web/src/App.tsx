import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import CodeEditorWindow, { type EditorFile } from "./components/CodeEditorWindow";
import InfoWindow from "./components/InfoWindow";
import FarmFeatureLayer from "./components/FarmFeatureLayer";
import InventoryBar from "./components/InventoryBar";
import { useDroneRuntime } from "./hooks/useDroneRuntime";
import { afterNextPaint, dismissBootScreen } from "./boot";
import { authStore, useAuth } from "./auth/index.ts";
import { entryButton } from "./auth/entry-button.ts";

/**
 * The Babylon.js scene is the largest dependency, so it loads as its own chunk instead of blocking the
 * first React render. The Python worker starts in parallel (useDroneRuntime), and the entry overlay
 * reports each part as ready only when it really is (`onSceneReady`, `pythonRuntime.status`).
 */
async function loadFarmScene() {
  const module = await import("./components/FarmScene");
  // Scene construction is synchronous and heavy: let the overlay paint first so the page never looks frozen on a blank screen.
  await afterNextPaint();
  return module;
}

/** Turns a failed scene chunk download or a failed WebGL/engine setup into state, instead of unmounting the whole app. */
class SceneBoundary extends Component<{ onError: (error: Error) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { this.props.onError(error instanceof Error ? error : new Error(String(error))); }
  render() { return this.state.failed ? null : this.props.children; }
}

const INITIAL_FILES: EditorFile[] = [
  {
    "id": "maze",
    "name": "maze",
    "code": "MAZE_SIZE = 4\nSUBSTANCE = MAZE_SIZE * 2**(num_unlocked(Unlocks.Mazes) - 1)\n\n\ndef go_to(tx, ty):\n    size = get_world_size()\n\n    while get_pos_x() != tx:\n        dx = (tx - get_pos_x()) % size\n        if dx <= size // 2:\n            move(East)\n        else:\n            move(West)\n\n    while get_pos_y() != ty:\n        dy = (ty - get_pos_y()) % size\n        if dy <= size // 2:\n            move(North)\n        else:\n            move(South)\n\n\ndef get_grid_n():\n    total_drones = max_drones()\n    world_size = get_world_size()\n\n    n = 1\n    while (n + 1) * (n + 1) <= total_drones and (n + 1) <= world_size:\n        n += 1\n    return n\n\n\ndef clone_harvest_loop():\n    # Drone phụ chỉ thu hoạch khi ô bên dưới đúng là Entities.Treasure\n    while True:\n        if get_entity_type() == Entities.Treasure:\n            harvest()\n\n\ndef create_maze_4x4_at_origin():\n    # Bước 3: Drone gốc về (0, 0), kiểm tra Treasure rồi tạo maze 4x4 nếu chưa là Hedge\n    go_to(0, 0)\n\n    if get_entity_type() == Entities.Treasure:\n        harvest()\n\n    if get_entity_type() != Entities.Hedge:\n        if get_ground_type() != Grounds.Grassland:\n            till()\n        plant(Entities.Bush)\n        use_item(Items.Weird_Substance, SUBSTANCE)\n\n\ndef run():\n    clear()\n\n    # Bước 1: Lấy (0, 0) làm điểm gốc, chỉ drone gốc ở đây\n    go_to(0, 0)\n    n = get_grid_n()\n\n    # Bước 2: Di chuyển tạo lưới n x n, drone clone chỉ harvest khi gặp Treasure, không spawn ở (0, 0)\n    for x in range(n):\n        for y in range(n):\n            go_to(x, y)\n\n            if (x != 0 or y != 0) and num_drones() < max_drones():\n                spawn_drone(clone_harvest_loop)\n\n    # Bước 3: Drone gốc quay về (0, 0) và lặp lại chu trình kiểm tra / tạo maze 4x4\n    while True:\n        create_maze_4x4_at_origin()\n\n\nrun()",
    "x": 48,
    "y": 64,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 1
  },
  {
    "id": "carrot",
    "name": "carrot",
    "code": "USE_WATER = True       # Bật tưới nước nếu có Items.Water\nUSE_FERTILIZER = True  # Bật bón phân nếu có Items.Fertilizer\n\n\ndef go_to(tx, ty):\n    size = get_world_size()\n\n    while get_pos_x() != tx:\n        dx = (tx - get_pos_x()) % size\n        if dx <= size // 2:\n            move(East)\n        else:\n            move(West)\n\n    while get_pos_y() != ty:\n        dy = (ty - get_pos_y()) % size\n        if dy <= size // 2:\n            move(North)\n        else:\n            move(South)\n\n\ndef boost_growth_if_needed():\n    if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:\n        use_item(Items.Water)\n\n    if USE_FERTILIZER and num_items(Items.Fertilizer) > 0:\n        use_item(Items.Fertilizer)\n\n\ndef harvest_and_plant_row(y):\n    size = get_world_size()\n    go_to(0, y)\n\n    for x in range(size):\n        # Thu hoạch cây cũ nếu đã chín hoặc khác loại\n        if get_entity_type() != None:\n            if can_harvest() or get_entity_type() != Entities.Carrot:\n                harvest()\n\n        # Đảm bảo ô là đất trồng (Soil)\n        if get_ground_type() != Grounds.Soil:\n            till()\n\n        # Trồng cà rốt nếu ô đang trống\n        if get_entity_type() == None:\n            plant(Entities.Carrot)\n            boost_growth_if_needed()\n\n        if x < size - 1:\n            move(East)\n\n\ndef harvest_only_row(y):\n    size = get_world_size()\n    go_to(0, y)\n\n    for x in range(size):\n        if can_harvest():\n            harvest()\n        if x < size - 1:\n            move(East)\n\n\ndef dispatch_rows(row_indices, worker_fn):\n    total = len(row_indices)\n    if total == 0:\n        return\n\n    max_d = max_drones()\n    slots = min(max_d, total)\n    chunks = []\n\n    for s in range(slots):\n        chunks.append([])\n\n    for i in range(total):\n        chunks[i % slots].append(row_indices[i])\n\n    for s in range(1, slots):\n        if num_drones() < max_d and len(chunks[s]) > 0:\n            def make_job(my_rows):\n                def job():\n                    for r in my_rows:\n                        worker_fn(r)\n                return job\n\n            spawn_drone(make_job(chunks[s]))\n\n    for r in chunks[0]:\n        worker_fn(r)\n\n    while num_drones() > 1:\n        pass\n\n\ndef run_best_carrot_16_drones():\n    size = get_world_size()\n    rows = []\n    for y in range(size):\n        rows.append(y)\n\n    # Lượt đầu: cày đất và trồng toàn bộ hàng\n    dispatch_rows(rows, harvest_and_plant_row)\n\n    # Vòng lặp chính: đợi chín -> thu hoạch & trồng lại ngay\n    while True:\n        go_to(0, 0)\n        while not can_harvest():\n            if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:\n                use_item(Items.Water)\n\n        dispatch_rows(rows, harvest_and_plant_row)\n\n\nrun_best_carrot_16_drones()",
    "x": 848,
    "y": 64,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 2
  },
  {
    "id": "pumpkin",
    "name": "pumpkin",
    "code": "USE_WATER = True\n\n\ndef go_to(tx, ty):\n    size = get_world_size()\n\n    while get_pos_x() != tx:\n        if (tx - get_pos_x()) % size <= size // 2:\n            move(East)\n        else:\n            move(West)\n\n    while get_pos_y() != ty:\n        if (ty - get_pos_y()) % size <= size // 2:\n            move(North)\n        else:\n            move(South)\n\n\ndef run_rows(rows, fn):\n    max_d = max_drones()\n    slots = min(max_d, len(rows))\n    chunks = []\n\n    for _ in range(slots):\n        chunks.append([])\n\n    for i in range(len(rows)):\n        chunks[i % slots].append(rows[i])\n\n    for s in range(1, slots):\n        if chunks[s] and num_drones() < max_d:\n            def make_job(my_rows):\n                def job():\n                    for r in my_rows:\n                        fn(r)\n                return job\n\n            spawn_drone(make_job(chunks[s]))\n\n    for r in chunks[0]:\n        fn(r)\n\n    while num_drones() > 1:\n        pass\n\n\ndef plant_and_fix_row(y):\n    size = get_world_size()\n    go_to(0, y)\n\n    for x in range(size):\n        ent = get_entity_type()\n\n        if ent != Entities.Pumpkin:\n            if ent != None:\n                harvest()\n            if get_ground_type() != Grounds.Soil:\n                till()\n            plant(Entities.Pumpkin)\n\n        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:\n            use_item(Items.Water)\n\n        if x < size - 1:\n            move(East)\n\n\ndef try_harvest_mega(size):\n    go_to(0, 0)\n    if get_entity_type() != Entities.Pumpkin or not can_harvest():\n        return False\n\n    id_start = measure()\n\n    go_to(size - 1, size - 1)\n    if get_entity_type() != Entities.Pumpkin or not can_harvest():\n        return False\n\n    id_end = measure()\n\n    if id_start != None and id_start == id_end:\n        go_to(0, 0)\n        harvest()\n        return True\n\n    return False\n\n\ndef main():\n    size = get_world_size()\n    rows = []\n    for y in range(size):\n        rows.append(y)\n\n    while True:\n        run_rows(rows, plant_and_fix_row)\n        try_harvest_mega(size)\n\n\nmain()",
    "x": 1648,
    "y": 64,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 3
  },
  {
    "id": "cactus",
    "name": "cactus",
    "code": "def go_to(tx, ty):\n    size = get_world_size()\n\n    while get_pos_x() != tx:\n        dx = (tx - get_pos_x()) % size\n        if dx <= size // 2:\n            move(East)\n        else:\n            move(West)\n\n    while get_pos_y() != ty:\n        dy = (ty - get_pos_y()) % size\n        if dy <= size // 2:\n            move(North)\n        else:\n            move(South)\n\n\ndef prep_and_plant_row(y):\n    # Cày đất nếu cần và trồng Cactus trên toàn bộ hàng y\n    size = get_world_size()\n    go_to(0, y)\n    for x in range(size):\n        if get_ground_type() != Grounds.Soil:\n            till()\n        if get_entity_type() != Entities.Cactus:\n            if get_entity_type() != None:\n                harvest()\n            plant(Entities.Cactus)\n        if x < size - 1:\n            move(East)\n\n\ndef sort_row_east(y):\n    # Sắp xếp tăng dần từ Tây sang Đông trên hàng y (dùng cocktail/bubble gọn)\n    size = get_world_size()\n    swapped = True\n    while swapped:\n        swapped = False\n        go_to(0, y)\n        for x in range(size - 1):\n            while not can_harvest():\n                pass\n            here = measure()\n            there = measure(East)\n            if there != None and here != None and here > there:\n                swap(East)\n                swapped = True\n            move(East)\n\n\ndef sort_col_north(x):\n    # Sắp xếp tăng dần từ Nam lên Bắc trên cột x\n    size = get_world_size()\n    swapped = True\n    while swapped:\n        swapped = False\n        go_to(x, 0)\n        for y in range(size - 1):\n            while not can_harvest():\n                pass\n            here = measure()\n            there = measure(North)\n            if there != None and here != None and here > there:\n                swap(North)\n                swapped = True\n            move(North)\n\n\ndef assign_items_to_16_drones(indices, worker_fn):\n    # Chia danh sách chỉ số hàng/cột cho tối đa 16 drone (drone chính + tối đa 15 clone)\n    size = len(indices)\n    if size == 0:\n        return\n\n    max_d = max_drones()\n    slots = min(max_d, size)\n    chunks = []\n\n    for s in range(slots):\n        chunks.append([])\n\n    for i in range(size):\n        chunks[i % slots].append(indices[i])\n\n    # Spawn drone phụ cho các nhóm từ 1..slots-1\n    for s in range(1, slots):\n        if num_drones() < max_d and len(chunks[s]) > 0:\n            def make_job(my_list):\n                def job():\n                    for idx in my_list:\n                        worker_fn(idx)\n                return job\n\n            spawn_drone(make_job(chunks[s]))\n\n    # Drone chính làm nhóm 0\n    for idx in chunks[0]:\n        worker_fn(idx)\n\n    # Chờ tất cả drone phụ hoàn tất lượt hiện tại trước khi sang pha tiếp theo\n    while num_drones() > 1:\n        pass\n\n\ndef run_fast_cactus_16_drones():\n    size = get_world_size()\n    rows = []\n    cols = []\n\n    for i in range(size):\n        rows.append(i)\n        cols.append(i)\n\n    while True:\n        # 1. Trồng xương rồng song song theo từng hàng\n        assign_items_to_16_drones(rows, prep_and_plant_row)\n\n        # 2. Sắp xếp từng hàng theo chiều Đông (để mọi drone hoàn tất trước khi xếp cột)\n        assign_items_to_16_drones(rows, sort_row_east)\n\n        # 3. Sắp xếp từng cột theo chiều Bắc\n        assign_items_to_16_drones(cols, sort_col_north)\n\n        # 4. Về (0, 0) đợi chín hẳn và thu hoạch trọn cụm đã xếp\n        go_to(0, 0)\n        while not can_harvest():\n            pass\n        harvest()\n\n\nrun_fast_cactus_16_drones()",
    "x": 48,
    "y": 1224,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 4
  },
  {
    "id": "tree",
    "name": "tree",
    "code": "USE_WATER = True\n\n\ndef go_to(tx, ty):\n    size = get_world_size()\n\n    while get_pos_x() != tx:\n        if (tx - get_pos_x()) % size <= size // 2:\n            move(East)\n        else:\n            move(West)\n\n    while get_pos_y() != ty:\n        if (ty - get_pos_y()) % size <= size // 2:\n            move(North)\n        else:\n            move(South)\n\n\ndef run_rows(rows, fn):\n    max_d = max_drones()\n    slots = min(max_d, len(rows))\n    chunks = []\n\n    for _ in range(slots):\n        chunks.append([])\n\n    for i in range(len(rows)):\n        chunks[i % slots].append(rows[i])\n\n    for s in range(1, slots):\n        if chunks[s] and num_drones() < max_d:\n            def make_job(my_rows):\n                def job():\n                    for r in my_rows:\n                        fn(r)\n                return job\n\n            spawn_drone(make_job(chunks[s]))\n\n    for r in chunks[0]:\n        fn(r)\n\n    while num_drones() > 1:\n        pass\n\n\ndef wood_row_worker(y):\n    size = get_world_size()\n    go_to(0, y)\n\n    for x in range(size):\n        if can_harvest():\n            harvest()\n\n        # Trồng Tree xen kẽ (x + y chẵn) để tránh kề nhau, còn lại trồng Bush\n        target_plant = Entities.Tree\n        if (x + y) % 2 != 0:\n            target_plant = Entities.Bush\n\n        if get_entity_type() != target_plant:\n            if get_entity_type() != None:\n                harvest()\n            plant(target_plant)\n\n        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:\n            use_item(Items.Water)\n\n        if x < size - 1:\n            move(East)\n\n\ndef main():\n    size = get_world_size()\n    rows = []\n    for y in range(size):\n        rows.append(y)\n\n    while True:\n        run_rows(rows, wood_row_worker)\n\n\nmain()",
    "x": 848,
    "y": 1224,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 5
  },
  {
    "id": "hay",
    "name": "hay",
    "code": "REPLANT_SAME = False   # True: trồng lại đúng loại cây vừa thu hoạch; False: chỉ thu hoạch\nUSE_WATER = False      # True: tưới nước khi độ ẩm thấp\n\n\ndef go_to(tx, ty):\n    size = get_world_size()\n\n    while get_pos_x() != tx:\n        if (tx - get_pos_x()) % size <= size // 2:\n            move(East)\n        else:\n            move(West)\n\n    while get_pos_y() != ty:\n        if (ty - get_pos_y()) % size <= size // 2:\n            move(North)\n        else:\n            move(South)\n\n\ndef run_rows(rows, fn):\n    max_d = max_drones()\n    slots = min(max_d, len(rows))\n    chunks = []\n\n    for _ in range(slots):\n        chunks.append([])\n\n    for i in range(len(rows)):\n        chunks[i % slots].append(rows[i])\n\n    for s in range(1, slots):\n        if chunks[s] and num_drones() < max_d:\n            def make_job(my_rows):\n                def job():\n                    for r in my_rows:\n                        fn(r)\n                return job\n\n            spawn_drone(make_job(chunks[s]))\n\n    for r in chunks[0]:\n        fn(r)\n\n    while num_drones() > 1:\n        pass\n\n\ndef smart_harvest_row(y):\n    size = get_world_size()\n    go_to(0, y)\n\n    for x in range(size):\n        ent = get_entity_type()\n\n        # Dọn bí ngô chết để không kẹt ô\n        if ent == Entities.Dead_Pumpkin:\n            harvest()\n            if REPLANT_SAME:\n                plant(Entities.Pumpkin)\n\n        # Chỉ thu hoạch khi cây đã chín hẳn\n        elif ent != None and can_harvest():\n            harvest()\n            if REPLANT_SAME and ent != Entities.Treasure:\n                plant(ent)\n\n        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:\n            use_item(Items.Water)\n\n        if x < size - 1:\n            move(East)\n\n\ndef main():\n    size = get_world_size()\n    rows = []\n    for y in range(size):\n        rows.append(y)\n\n    while True:\n        run_rows(rows, smart_harvest_row)\n\n\nmain()",
    "x": 1648,
    "y": 1224,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 6
  },
  {
    "id": "bone",
    "name": "bone",
    "code": "MAX_TAIL_STEPS = 250  # Điều chỉnh giới hạn số táo ăn mỗi lượt trước khi quy đổi xương\n\n\ndef ensure_even_size():\n    size = get_world_size()\n    if size % 2 != 0:\n        set_world_size(size - 1)\n        size = get_world_size()\n    return size\n\n\ndef step_hamiltonian(size):\n    x = get_pos_x()\n    y = get_pos_y()\n\n    # Hàng đáy y = 0: đi sang West về (0, 0), riêng tại (0, 0) đi North lên cột 0\n    if y == 0:\n        if x == 0:\n            return move(North)\n        return move(West)\n\n    # Cột cuối cùng (x = size - 1): đi xuống South tới y = 0\n    if x == size - 1:\n        return move(South)\n\n    # Các cột chẵn (x % 2 == 0): đi lên North tới y = size - 1, chạm đỉnh thì sang East\n    if x % 2 == 0:\n        if y < size - 1:\n            return move(North)\n        return move(East)\n\n    # Các cột lẻ (x % 2 == 1): đi xuống South tới y = 1, chạm đáy (y = 1) thì sang East\n    if y > 1:\n        return move(South)\n    return move(East)\n\n\ndef claim_bones():\n    # Tháo mũ khủng long để quy đổi độ dài đuôi n thành n^2 Items.Bone\n    change_hat(Hats.Straw_Hat)\n\n\ndef farm_bones_loop():\n    if num_items(Items.Cactus) <= 0:\n        return\n\n    clear()\n    size = ensure_even_size()\n    change_hat(Hats.Dinosaur_Hat)\n\n    eaten = 0\n    while eaten < MAX_TAIL_STEPS:\n        # Đọc tọa độ táo kế tiếp nếu có trước khi di chuyển\n        apple_pos = measure()\n        before_x = get_pos_x()\n        before_y = get_pos_y()\n\n        moved = step_hamiltonian(size)\n        if not moved:\n            # Bị chặn đường (thường do đuôi đã lấp kín hoặc sát mép) -> quy đổi xương ngay\n            break\n\n        # Nếu trước khi bước có táo hoặc tọa độ thay đổi sau khi ăn táo\n        if apple_pos != None and (get_pos_x() != before_x or get_pos_y() != before_y):\n            eaten += 1\n\n    claim_bones()\n\n\ndef main():\n    while True:\n        if num_items(Items.Cactus) > 0:\n            farm_bones_loop()\n\n\nmain()",
    "x": 48,
    "y": 2384,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 7
  },
  {
    "id": "sunflower",
    "name": "sunflower",
    "code": "USE_WATER = True      # Tưới nước để hướng dương lớn nhanh hơn\nMIN_HIGH_PETALS = 12  # Ngưỡng số cánh cao để ưu tiên thu hoạch trước\n\n\ndef go_to(tx, ty):\n    size = get_world_size()\n\n    while get_pos_x() != tx:\n        if (tx - get_pos_x()) % size <= size // 2:\n            move(East)\n        else:\n            move(West)\n\n    while get_pos_y() != ty:\n        if (ty - get_pos_y()) % size <= size // 2:\n            move(North)\n        else:\n            move(South)\n\n\ndef run_rows(rows, fn):\n    max_d = max_drones()\n    slots = min(max_d, len(rows))\n    chunks = []\n\n    for s in range(slots):\n        chunks.append([])\n\n    for i in range(len(rows)):\n        chunks[i % slots].append(rows[i])\n\n    for s in range(1, slots):\n        if chunks[s] and num_drones() < max_d:\n            def make_job(my_rows):\n                def job():\n                    for r in my_rows:\n                        fn(r)\n                return job\n\n            spawn_drone(make_job(chunks[s]))\n\n    for r in chunks[0]:\n        fn(r)\n\n    while num_drones() > 1:\n        pass\n\n\ndef plant_sunflower_row(y):\n    size = get_world_size()\n    go_to(0, y)\n\n    for x in range(size):\n        ent = get_entity_type()\n        if ent != None and ent != Entities.Sunflower:\n            harvest()\n            ent = None\n\n        if get_ground_type() != Grounds.Soil:\n            till()\n\n        if ent == None:\n            plant(Entities.Sunflower)\n\n        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:\n            use_item(Items.Water)\n\n        if x < size - 1:\n            move(East)\n\n\ndef harvest_high_petals_row(y):\n    # Thu hoạch trước các cây chín có số cánh cao để ăn thưởng Power\n    size = get_world_size()\n    go_to(0, y)\n\n    for x in range(size):\n        if get_entity_type() == Entities.Sunflower and can_harvest():\n            petals = measure()\n            if petals != None and petals >= MIN_HIGH_PETALS:\n                harvest()\n                plant(Entities.Sunflower)\n\n        if x < size - 1:\n            move(East)\n\n\ndef harvest_and_replant_row(y):\n    # Thu hoạch toàn bộ phần còn lại đã chín và trồng lại ngay\n    size = get_world_size()\n    go_to(0, y)\n\n    for x in range(size):\n        if get_entity_type() == Entities.Sunflower and can_harvest():\n            harvest()\n            plant(Entities.Sunflower)\n\n        if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:\n            use_item(Items.Water)\n\n        if x < size - 1:\n            move(East)\n\n\ndef main():\n    size = get_world_size()\n    rows = []\n    for y in range(size):\n        rows.append(y)\n\n    # Trồng lượt đầu trên toàn bản đồ\n    run_rows(rows, plant_sunflower_row)\n\n    while True:\n        # Đợi hướng dương chín\n        go_to(0, 0)\n        while not can_harvest():\n            if USE_WATER and num_items(Items.Water) > 0 and get_water() < 0.75:\n                use_item(Items.Water)\n\n        # Ưu tiên thu hoạch bông nhiều cánh trước, rồi thu hoạch hết & trồng lại\n        run_rows(rows, harvest_high_petals_row)\n        run_rows(rows, harvest_and_replant_row)\n\n\nmain()",
    "x": 848,
    "y": 2384,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 8
  },
  {
    "id": "n-queens",
    "name": "n_queens",
    "code": "# N-Queens: tự tìm bù nhìn đầu tiên rồi đặt các bù nhìn còn lại.\n# scarecrow() lần đầu đặt ở ô ngẫu nhiên và không có API đọc vị trí, nhưng bù nhìn\n# làm tăng sản lượng: cỏ cho 2 Hay (thay vì 1) nếu ô cỏ nằm trên chính bù nhìn\n# hoặc kề sát nó (vùng 3x3).\n# Việc được chia cho nhiều drone phụ chạy lần lượt.\n\n\ndef go_to(tx, ty):\n    size = get_world_size()\n\n    while get_pos_x() != tx:\n        if (tx - get_pos_x()) % size <= size // 2:\n            move(East)\n        else:\n            move(West)\n\n    while get_pos_y() != ty:\n        if (ty - get_pos_y()) % size <= size // 2:\n            move(North)\n        else:\n            move(South)\n\n\ndef near(tile, other):\n    return abs(tile[0] - other[0]) <= 1 and abs(tile[1] - other[1]) <= 1\n\n\ndef run_on_new_drone(job, arg):\n    drone = spawn_drone(job, arg)\n    if drone == None:\n        raise RuntimeError(\"Không tạo được drone phụ.\")\n    return wait_for(drone)\n\n\ndef probe(tile):\n    # True nếu bù nhìn nằm trong vùng 3x3 quanh ô này.\n    go_to(tile[0], tile[1])\n    before = num_items(Items.Hay)\n    harvest()\n    gained = num_items(Items.Hay) - before\n    if gained != 1 and gained != 2:\n        raise RuntimeError(\"Ô dò không có cỏ chín, hãy chạy lại script.\")\n    return gained == 2\n\n\ndef probe_points(size):\n    # Các vùng 3x3 quanh những điểm này phủ kín một hàng (hoặc cột).\n    points = list(range(1, size, 3))\n    if size - 1 - points[-1] > 1:\n        points.append(size - 1)\n    return points\n\n\ndef scan_row(y):\n    misses = []\n    for x in probe_points(get_world_size()):\n        if probe([x, y]):\n            return [[x, y], misses]\n        misses.append([x, y])\n    return [None, misses]\n\n\ndef pin_down(found):\n    size = get_world_size()\n    hit = found[0]\n    misses = found[1]\n    candidates = []\n    for x in range(max(0, hit[0] - 1), min(size, hit[0] + 2)):\n        for y in range(max(0, hit[1] - 1), min(size, hit[1] + 2)):\n            if not any(near([x, y], miss) for miss in misses):\n                candidates.append([x, y])\n\n    for x in range(max(0, hit[0] - 2), min(size, hit[0] + 3)):\n        for y in range(max(0, hit[1] - 2), min(size, hit[1] + 3)):\n            inside = [tile for tile in candidates if near(tile, [x, y])]\n            # Chỉ dò ô nào giúp loại bớt ứng viên.\n            if 0 < len(inside) < len(candidates):\n                if probe([x, y]):\n                    candidates = inside\n                else:\n                    candidates = [tile for tile in candidates if tile not in inside]\n\n    if len(candidates) != 1:\n        raise RuntimeError(\"Không xác định được vị trí bù nhìn đầu tiên.\")\n    return candidates[0]\n\n\ndef find_first_scarecrow():\n    misses = []\n    for y in probe_points(get_world_size()):\n        found = run_on_new_drone(scan_row, y)\n        misses.extend(found[1])\n        if found[0] != None:\n            return run_on_new_drone(pin_down, [found[0], misses])\n    raise RuntimeError(\"Không tìm thấy bù nhìn đầu tiên.\")\n\n\ndef open_columns(size, row, queens):\n    return [\n        x for x in range(size)\n        if all(x != qx and abs(x - qx) != abs(row - qy) for qy, qx in queens.items())\n    ]\n\n\ndef solve(size, queens):\n    # Backtracking; queens là dict {hàng: cột}. Luôn xử lý hàng còn ít lựa chọn nhất\n    # trước, nhờ vậy farm 32x32 vẫn giải nhanh.\n    if len(queens) == size:\n        return True\n\n    best_row = None\n    best_columns = None\n    for row in range(size):\n        if row in queens:\n            continue\n        columns = open_columns(size, row, queens)\n        if len(columns) == 0:\n            return False\n        if best_columns == None or len(columns) < len(best_columns):\n            best_row = row\n            best_columns = columns\n\n    for x in best_columns:\n        queens[best_row] = x\n        if solve(size, queens):\n            return True\n        del queens[best_row]\n\n    return False\n\n\ndef place(tiles):\n    for tile in tiles:\n        go_to(tile[0], tile[1])\n        if not scarecrow():\n            raise RuntimeError(\"Không đặt được bù nhìn: ô đã có bù nhìn.\")\n\n\ndef main():\n    clear()  # Chỉ reset TRƯỚC bù nhìn đầu tiên.\n    size = get_world_size()\n\n    if size == 2 or size == 3:\n        print(\"Farm\", size, \"x\", size, \"không có lời giải N-Queens.\")\n        return\n\n    if not scarecrow():\n        raise RuntimeError(\"Không đặt được bù nhìn đầu tiên.\")\n\n    if size > 1:\n        first = find_first_scarecrow()\n        queens = {first[1]: first[0]}\n        if not solve(size, queens):\n            raise RuntimeError(\"Không có lời giải với bù nhìn đầu tiên này.\")\n\n        tiles = [[queens[y], y] for y in range(size) if y != first[1]]\n        for start in range(0, len(tiles), 8):\n            run_on_new_drone(place, tiles[start:start + 8])\n\n    if n_queens_solved():\n        print(\"Đã giải xong N-Queens!\")\n    else:\n        raise RuntimeError(\"Bàn cờ chưa hợp lệ.\")\n\n\nmain()",
    "x": 1648,
    "y": 2384,
    "width": 760,
    "height": 1120,
    "minimized": false,
    "zIndex": 9
  }
];

export default function App() {
  const [files, setFiles] = useState(INITIAL_FILES);
  const [workspaceTransform, setWorkspaceTransform] = useState({ x: 0, y: 0, scale: 0.35 });
  const workspaceTransformRef = useRef(workspaceTransform);
  const [farmFeatureOpen, setFarmFeatureOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [hasEntered, setHasEntered] = useState(false);
  const [entryVisible, setEntryVisible] = useState(true);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [FarmScene] = useState(() => lazy(loadFarmScene));
  const [loginRequested, setLoginRequested] = useState(false);
  const auth = useAuth();
  // Stable booleans (not the user/session objects) so token refreshes never re-run the entry effects below.
  const signedIn = auth.guest || (auth.user !== null && auth.profile !== null);
  const zIndex = useRef(1);
  const { snapshot, pythonRuntime, retryPython, farm, farmState, progression, apis, manifest, attachRenderer, run, step, stop, unlockNode } = useDroneRuntime();
  const [runFileId, setRunFileId] = useState<string | null>(null);
  const executionBusy = snapshot.state === "running" || snapshot.state === "loading" || snapshot.state === "paused";

  const loadingProgress = Math.round((sceneReady ? 50 : 0) + Math.max(0, Math.min(100, pythonRuntime.progress)) * 0.5);

  // The entry overlay is now in the DOM: remove the static boot screen from index.html once it has painted.
  useEffect(() => { void dismissBootScreen(); }, []);

  const loadFailed = pythonRuntime.status === "error" || sceneError !== null;

  useEffect(() => {
    if (loadFailed || !signedIn) {
      setLoginRequested(false);
      return;
    }
    if (!loginRequested || !sceneReady || pythonRuntime.status !== "ready") return;
    setHasEntered(true);
  }, [loginRequested, loadFailed, signedIn, sceneReady, pythonRuntime.status]);

  // Hide the overlay after its leave animation. Separate from the effect above so later state changes cannot cancel it.
  useEffect(() => {
    if (!hasEntered) return;
    const timeout = window.setTimeout(() => setEntryVisible(false), 850);
    return () => window.clearTimeout(timeout);
  }, [hasEntered]);

  // Coming back from Google: the player already asked to play, so enter without a second click.
  useEffect(() => {
    if (signedIn && authStore.takeReturnFromSignIn()) setLoginRequested(true);
  }, [signedIn]);

  // Signed out (or the session could not be refreshed) while playing: return to the login screen.
  useEffect(() => {
    if (hasEntered && auth.configured && !auth.loading && auth.user === null && !auth.guest) window.location.reload();
  }, [hasEntered, auth.configured, auth.loading, auth.user, auth.guest]);

  const entry = entryButton({ loadFailed, loginRequested, auth });
  const guestAvailable = !loadFailed && !auth.loading && !auth.signingIn && !auth.user && !auth.guest;
  const onEntryClick = () => {
    if (entry.action === "retry-load") retryLoading();
    else if (entry.action === "login") auth.login();
    else if (entry.action === "retry-profile") auth.retryProfile();
    else if (entry.action === "enter") setLoginRequested(true);
  };
  const playerName = auth.profile?.display_name ?? auth.profile?.email ?? auth.user?.email ?? "your Google account";

  /** A Python failure retries in place; a scene failure reloads the page (nothing is lost before login, and a failed chunk is fetched fresh). */
  const retryLoading = () => {
    if (sceneError !== null) window.location.reload();
    else retryPython();
  };

  /** Only scripts reachable through `import` are sent, so unrelated open files never break a run. */
  const modulesFor = (entryId: string) => {
    const byName = new Map(files.filter(file => file.id !== entryId && /^[A-Za-z_]\w*$/.test(file.name)).map(file => [file.name, file.code] as const));
    const importsOf = (code: string): string[] => [...code.matchAll(/^[ \t]*(?:from[ \t]+([A-Za-z_]\w*)[ \t]+import\b|import[ \t]+([A-Za-z_]\w*(?:[ \t]*,[ \t]*[A-Za-z_]\w*)*))/gm)]
      .flatMap(match => (match[1] ?? match[2] ?? "").split(",").map(name => name.trim()));
    const needed: Record<string, string> = {};
    const queue = importsOf(files.find(file => file.id === entryId)?.code ?? "");
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      const code = byName.get(name);
      if (code === undefined || name in needed) continue;
      needed[name] = code;
      queue.push(...importsOf(code));
    }
    return needed;
  };

  const runFile = (id: string, source: string) => {
    setRunFileId(id);
    void run(source, modulesFor(id));
  };

  const stepFile = (id: string, source: string) => {
    if (snapshot.state === "paused") step();
    else { setRunFileId(id); step(source, modulesFor(id)); }
  };

  const updateFile = (id: string, patch: Partial<EditorFile>) => {
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (!/^[A-Za-z_]\w*$/.test(name) || files.some(file => file.id !== id && file.name === name)) return;
      patch = { ...patch, name };
    }
    setFiles(current => current.map(file => file.id === id ? { ...file, ...patch } : file));
  };
  const focusFile = (id: string) => {
    zIndex.current += 1;
    updateFile(id, { zIndex: zIndex.current });
  };
  const createFile = useCallback(() => {
    const id = `script-${Date.now()}`;
    zIndex.current += 1;
    setFiles(current => {
      const rect = document.querySelector(".workspace-layer")?.getBoundingClientRect();
      const viewportWidth = rect?.width ?? window.innerWidth;
      const viewportHeight = rect?.height ?? window.innerHeight;
      const transform = workspaceTransformRef.current;
      const number = current.length + 1;
      const offset = (current.length % 4) * 28;
      const minX = (16 - transform.x) / transform.scale;
      const minY = (16 - transform.y) / transform.scale;
      const maxX = (viewportWidth - transform.x) / transform.scale - 696;
      const maxY = (viewportHeight - transform.y) / transform.scale - 976;
      const centeredX = (viewportWidth / 2 - transform.x) / transform.scale - 340 + offset;
      const centeredY = (viewportHeight / 2 - transform.y) / transform.scale - 480 + offset;
      const x = Math.max(minX, Math.min(centeredX, Math.max(minX, maxX)));
      const y = Math.max(minY, Math.min(centeredY, Math.max(minY, maxY)));
      return [...current, {
        id, name: `script${number}`, code: "# New helper script\n",
        x, y, width: 680, height: 960, minimized: false, zIndex: zIndex.current,
      }];
    });
  }, []);
  const closeFile = (id: string) => {
    if (id === runFileId && executionBusy) stop();
    setFiles(current => current.filter(file => file.id !== id));
  };

  const commitWorkspaceTransform = (next: typeof workspaceTransform) => {
    workspaceTransformRef.current = next;
    setWorkspaceTransform(next);
  };
  const onScenePan = (deltaX: number, deltaY: number) => {
    const current = workspaceTransformRef.current;
    commitWorkspaceTransform({ ...current, x: current.x + deltaX, y: current.y + deltaY });
  };
  const onSceneZoom = (factor: number, anchorClientX: number, anchorClientY: number) => {
    const current = workspaceTransformRef.current;
    const nextScale = Math.max(0.05, Math.min(1.12, current.scale * factor));
    const rect = document.querySelector(".game-shell")?.getBoundingClientRect();
    if (!rect) return;

    // Use the screen position of Babylon's camera target as the shared zoom pivot.
    const anchorX = anchorClientX - rect.left;
    const anchorY = anchorClientY - rect.top;
    const ratio = nextScale / current.scale;
    commitWorkspaceTransform({
      scale: nextScale,
      x: anchorX - (anchorX - current.x) * ratio,
      y: anchorY - (anchorY - current.y) * ratio,
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        createFile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createFile]);

  return (
    <main className="game-shell" aria-label="Verdant game">
      <div className={`game-content${hasEntered ? " is-entered" : ""}`}>
      <section className="game-layer game-layer--world" aria-label="Farm world">
        <SceneBoundary onError={error => { console.error("[verdant] 3D world failed to start", error); setSceneError(error.message || "The 3D world could not start."); }}>
          <Suspense fallback={null}>
            <FarmScene farm={farm} farmState={farmState} drones={snapshot.drones} onDroneRenderer={attachRenderer} onSceneReady={setSceneReady} onScenePan={onScenePan} onSceneZoom={onSceneZoom} />
          </Suspense>
        </SceneBoundary>
      </section>
      {!farmFeatureOpen && <nav className="workspace-toolbar" aria-label="Workspace tools">
        <button className="workspace-toolbar__button" type="button" aria-label="New file" title="New file" onClick={createFile}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
        <button className={["workspace-toolbar__button", infoOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Information" title="Information" aria-expanded={infoOpen} onClick={() => setInfoOpen(current => !current)}><span className="workspace-toolbar__info-glyph" aria-hidden="true">i</span></button>
        <button className={["workspace-toolbar__button", farmFeatureOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Farm features" title="Farm features" aria-expanded={farmFeatureOpen} onClick={() => setFarmFeatureOpen(current => !current)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-9M12 15c-5 0-8-3-8-8 5 0 8 0 8 8ZM12 12c0-5 3-8 8-8 0 5-3 8-8 8Z" /></svg></button>
        <button className="workspace-toolbar__button" type="button" aria-label={auth.guest ? "Exit Guest mode" : "Sign out"} title={auth.guest ? "Exit Guest mode" : "Sign out"} onClick={() => { if (auth.guest) { auth.endGuest(); window.location.reload(); } else void auth.logout(); }}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" /></svg></button>
      </nav>}
      {infoOpen && <InfoWindow onClose={() => setInfoOpen(false)} onFocus={() => {}} />}
      <InventoryBar amounts={farm.inventory} />
      <section className="workspace-layer" aria-label="Code workspace">
        <div className="workspace-world" style={{ transform: `translate(${workspaceTransform.x}px, ${workspaceTransform.y}px) scale(${workspaceTransform.scale})` }}>
          {files.map(file => <CodeEditorWindow key={file.id} file={file} scale={workspaceTransform.scale} execution={file.id === runFileId ? snapshot : null} apis={apis} manifest={manifest} pythonRuntime={pythonRuntime} onRetryPython={retryPython} executionBusy={executionBusy} onChange={updateFile} onClose={closeFile} onFocus={focusFile} onRun={runFile} onStop={stop} onStep={stepFile} />)}
        </div>
      </section>
      {farmFeatureOpen && <FarmFeatureLayer onClose={() => setFarmFeatureOpen(false)} progression={progression} onUnlock={unlockNode} />}
      </div>
      {entryVisible && <div className={`entry-overlay${hasEntered ? " is-leaving" : ""}`} aria-label="Verdant welcome screen">
        <section className="entry-login" aria-labelledby="entry-title">
          <div className="entry-login__brand">VERDANT</div>
          <div className="entry-login__eyebrow">A WORLD TO GROW</div>
          <h1 id="entry-title">Welcome back</h1>
          <p className="entry-login__description">Your little world is waiting. Step inside and let it grow.</p>
          <div className="entry-login__divider" />
          <button className="entry-login__button" type="button" disabled={entry.disabled} onClick={onEntryClick}>{entry.label}</button>
          {guestAvailable && <button className="entry-login__guest-button" type="button" onClick={() => { auth.startGuest(); setLoginRequested(true); }}>SIGN IN AS GUEST</button>}
          {auth.error !== null && <p className="entry-login__error" role="alert">{auth.error}</p>}
          <p className="entry-login__note">{auth.guest ? "Playing as Guest. This mode stays on this device." : auth.user ? `Signed in as ${playerName}` : "Sign in with your Google account to play."}{auth.user && !loginRequested && <> · <button className="entry-login__link" type="button" onClick={() => void auth.logout()}>Not you? Sign out</button></>}</p>
          <div className="entry-login__footer">GROW AT YOUR OWN PACE</div>
        </section>
        <section className="entry-loading" aria-label="Loading game">
          <div className="entry-loading__topline"><span>VERDANT / WORLD SYSTEM</span><span>BUILD 01</span></div>
          <div className="entry-loading__center">
            <div className="entry-loading__mark" aria-hidden="true">V</div>
            <div className="entry-loading__title">A quieter kind of world.</div>
            <div className="entry-loading__subtitle">{sceneError !== null ? sceneError : pythonRuntime.status === "error" ? (pythonRuntime.error ?? "Python runtime could not start.") : "Preparing your fields, tools and little possibilities."}</div>
          </div>
          <div className="entry-loading__bottom">
            <div className="entry-loading__status"><span>{sceneError !== null ? "3D WORLD FAILED TO START" : pythonRuntime.status === "error" ? "PYTHON INITIALIZATION FAILED" : !sceneReady && pythonRuntime.status !== "ready" ? "BUILDING WORLD & PYTHON RUNTIME" : !sceneReady ? "FINALIZING 3D WORLD" : pythonRuntime.status === "ready" ? "WORLD READY" : pythonRuntime.stage.toUpperCase()}</span><strong>{loadingProgress}%</strong></div>
            <div className="entry-loading__track"><div className="entry-loading__fill" style={{ width: `${loadingProgress}%` }} /></div>
            <div className="entry-loading__caption"><span>PLEASE WAIT</span><span>EVERYTHING STARTS WITH A SEED</span></div>
          </div>
        </section>
      </div>}
    </main>
  );
}
