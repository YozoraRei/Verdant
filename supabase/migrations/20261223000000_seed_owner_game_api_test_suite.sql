-- Seed a block-mode Game API regression suite for the Verdant owner account.
-- Never overwrite an existing script with the same id or name.
do $$
declare owner_id constant uuid := 'b2988512-c92e-4cd2-816c-c97973f780f3';
begin
  if not exists (select 1 from auth.users where id = owner_id and lower(email) = 'nam.lhn.68cntt@ntu.edu.vn') then
    raise exception 'VERDANT owner account UUID/email mismatch; refusing to seed test script.';
  end if;
  if not exists (select 1 from public.player_scripts where user_id = owner_id and (id = 'game-api-test-suite' or name = 'game_api_test_suite')) then
    insert into public.player_scripts (user_id,id,name,source,x,y,width,height,minimized,z_index)
    values (owner_id,'game-api-test-suite','game_api_test_suite',$verdant_source$# verdant-blocks:[{"kind":"code","name":"","args":"# Verdant Game API Test Suite\n# Read-only checks run by default. Set RUN_MUTATING_TESTS = True to alter the farm.\nRUN_MUTATING_TESTS = False\nprint(\"=== VERDANT API TEST SUITE ===\")\nprint(\"World size:\", get_world_size())\nprint(\"Position:\", get_pos_x(), get_pos_y())\nprint(\"Entity / ground:\", get_entity_type(), get_ground_type())\nprint(\"Can harvest:\", can_harvest())\nprint(\"Water level:\", get_water())\nprint(\"Measure current tile:\", measure())\nprint(\"Hay inventory:\", num_items(Items.Hay))\nprint(\"Carrot cost:\", get_cost(Entities.Carrot))\nprint(\"Ticks / time:\", get_tick_count(), get_time())\nprint(\"Drone capacity:\", num_drones(), max_drones())\n\nfor direction in [North, East, South, West]:\n    print(\"Movement probe\", direction, can_move(direction))\n\ndef drone_probe():\n    return (get_pos_x(), get_pos_y())\n\nif num_unlocked(Unlocks.Megafarm):\n    worker = spawn_drone(drone_probe)\n    if worker is not None:\n        print(\"Spawned drone\", worker)\n        print(\"Drone X / Y / position:\", get_drone_pos_x(worker), get_drone_pos_y(worker), get_drone_position(worker))\n        print(\"Drone finished:\", has_finished(worker))\n        print(\"Drone result / wait:\", wait_for(worker))\n\nif RUN_MUTATING_TESTS:\n    # The following section changes the farm and is disabled by default.\n    change_hat(Hats.Straw_Hat)\n    if can_move(North):\n        move(North)\n    if can_harvest():\n        harvest()\n    till()\n    puddle()\n    till()\n    plant(Entities.Carrot)\n    if num_items(Items.Water) > 0:\n        use_item(Items.Water)\n    if num_items(Items.Fertilizer) > 0:\n        use_item(Items.Fertilizer)\n    plant(Entities.Bush)\n    if num_unlocked(Unlocks.Mazes):\n        use_item(Items.Weird_Substance, 2)\n    scarecrow()\n    swap(East)\n    if num_unlocked(Unlocks.Dinosaurs):\n        change_hat(Hats.Dinosaur_Hat)\n        change_hat(Hats.Straw_Hat)\n    # clear() resets plots, buildings, maze, drone position and clocks.\n    clear()\n","children":[]}]
# Verdant Game API Test Suite
# Read-only checks run by default. Set RUN_MUTATING_TESTS = True to alter the farm.
RUN_MUTATING_TESTS = False
print("=== VERDANT API TEST SUITE ===")
print("World size:", get_world_size())
print("Position:", get_pos_x(), get_pos_y())
print("Entity / ground:", get_entity_type(), get_ground_type())
print("Can harvest:", can_harvest())
print("Water level:", get_water())
print("Measure current tile:", measure())
print("Hay inventory:", num_items(Items.Hay))
print("Carrot cost:", get_cost(Entities.Carrot))
print("Ticks / time:", get_tick_count(), get_time())
print("Drone capacity:", num_drones(), max_drones())

for direction in [North, East, South, West]:
    print("Movement probe", direction, can_move(direction))

def drone_probe():
    return (get_pos_x(), get_pos_y())

if num_unlocked(Unlocks.Megafarm):
    worker = spawn_drone(drone_probe)
    if worker is not None:
        print("Spawned drone", worker)
        print("Drone X / Y / position:", get_drone_pos_x(worker), get_drone_pos_y(worker), get_drone_position(worker))
        print("Drone finished:", has_finished(worker))
        print("Drone result / wait:", wait_for(worker))

if RUN_MUTATING_TESTS:
    # The following section changes the farm and is disabled by default.
    change_hat(Hats.Straw_Hat)
    if can_move(North):
        move(North)
    if can_harvest():
        harvest()
    till()
    puddle()
    till()
    plant(Entities.Carrot)
    if num_items(Items.Water) > 0:
        use_item(Items.Water)
    if num_items(Items.Fertilizer) > 0:
        use_item(Items.Fertilizer)
    plant(Entities.Bush)
    if num_unlocked(Unlocks.Mazes):
        use_item(Items.Weird_Substance, 2)
    scarecrow()
    swap(East)
    if num_unlocked(Unlocks.Dinosaurs):
        change_hat(Hats.Dinosaur_Hat)
        change_hat(Hats.Straw_Hat)
    # clear() resets plots, buildings, maze, drone position and clocks.
    clear()
$verdant_source$,64,80,820,1080,false,
      coalesce((select max(z_index) + 1 from public.player_scripts where user_id = owner_id),1));
  end if;
end $$;