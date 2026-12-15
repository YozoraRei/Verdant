# API

Sinh từ registry. Mô tả lệnh giữ nguyên tiếng Anh như trong trình soạn mã.

| Lệnh | Nhóm | Mô tả |
|---|---|---|
| `clear` | core | Reset plots, buildings, maze, drone position and clocks while preserving inventory quantities. |
| `move` | core | Move one tile. Farm edges wrap; maze hedges block movement. Returns False when a wall blocks the step. |
| `can_move` | core | True if the next tile is reachable without crossing a maze hedge. Farm edges otherwise wrap around. |
| `get_world_size` | core | The width (and height) of the farm in tiles. |
| `scarecrow` | farming | VERDANT only. First call: a scarecrow on a random tile. Later calls: one under the drone. Boosts yield along queen lines. |
| `n_queens_solved` | farming | VERDANT only. True when N scarecrows on the N×N farm do not share a row, column or diagonal. |
| `get_pos_x` | core | The drone's current X tile coordinate. It grows towards the East. |
| `get_pos_y` | core | The drone's current Y tile coordinate. It grows towards the North. |
| `can_harvest` | farming | True when the tile under the drone holds a fully grown entity. Always False for a dead pumpkin. |
| `harvest` | farming | Harvest the entity under the drone. A maze treasure yields Gold; crops retain their existing maturity and harvest rules. |
| `plant` | farming | Pay the entity's cost and replace whatever is on the tile under the drone. The previous plant or beehive is removed even if it has not been harvested. Returns False if you cannot afford it or the ground is wrong. Takes 200 ticks on success, 1 otherwise. |
| `till` | farming | Grassland -> Soil, Soil -> Grassland, Water -> Soil. Clears the current tile entity. |
| `puddle` | farming | Grassland/Soil -> Water; Water -> Grassland on the current tile. |
| `get_entity_type` | farming | The plant or entity under the drone, including Treasure when the drone reaches it, or None if empty. |
| `get_ground_type` | farming | The ground under the drone: Grounds.Grassland, Grounds.Soil or Grounds.Water. |
| `get_water` | farming | The water level of the ground under the drone, between 0 and 1. Plants grow 1x as fast at 0 and 5x as fast at 1. |
| `use_item` | farming | Use Water or Fertilizer on the current tile. Weird_Substance on a Bush creates an n x n maze, bounded by the available farm area; using it on Treasure relocates it. |
| `measure` | farming | Measure sunflowers, cacti and pumpkins as before; in a maze, returns the absolute x/y treasure coordinates as a Python tuple. |
| `swap` | farming | Swap the entity under the drone with the one next to it in `direction`. Only cacti (and empty soil) can be swapped. Returns True on success. Takes 200 ticks on success, 1 otherwise. |
| `num_items` | advanced | How many of an item you currently hold. |
| `num_unlocked` | advanced | 1 if an unlock, entity, ground or item is unlocked, 0 otherwise. Upgrade levels do not exist in Verdant yet. |
| `get_cost` | advanced | The cost of planting an entity as a dict of items and amounts. Unlock costs are not charged in Verdant yet. |
| `spawn_drone` | advanced | Spawn an independent Drone at the current position and run a Python function with copied arguments. |
| `get_drone_pos_x` | advanced | X tile coordinate of a spawned Drone handle. Useful for coordinating a one-tile gap between independent workers. |
| `get_drone_position` | advanced | Logical (x, y) tile coordinate of a spawned Drone handle. |
| `get_drone_pos_y` | advanced | Y tile coordinate of a spawned Drone handle. |
| `num_drones` | advanced | Number of Drones whose functions are still executing, including the original Drone while its function is running. |
| `max_drones` | advanced | Maximum number of Drones that can exist simultaneously. |
| `has_finished` | advanced | Check whether a spawned Drone has finished without waiting. |
| `wait_for` | advanced | Wait for a spawned Drone to finish and return its function result. Waiting consumes no execution units until the Drone has already finished. |
| `get_tick_count` | advanced | The number of ticks executed since this Run started. Free. |
| `get_time` | advanced | Game time in seconds. Free. |
