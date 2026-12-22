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
    values (owner_id,'game-api-test-suite','game_api_test_suite',$verdant_source$# verdant-blocks:[{"kind":"code","name":"","args":"# Verdant Game API Test Suite\n# Read-only checks run by default. Set RUN_MUTATING_TESTS = True to alter the farm.\nRUN_MUTATING_TESTS = False","children":[]},{"kind":"call","name":"print","args":"\"=== VERDANT API TEST SUITE ===\"","children":[]},{"kind":"call","name":"print","args":"\"World size:\", get_world_size()","children":[]},{"kind":"call","name":"print","args":"\"Position:\", get_pos_x(), get_pos_y()","children":[]},{"kind":"call","name":"print","args":"\"Entity / ground:\", get_entity_type(), get_ground_type()","children":[]},{"kind":"call","name":"print","args":"\"Can harvest:\", can_harvest()","children":[]},{"kind":"call","name":"print","args":"\"Water level:\", get_water()","children":[]},{"kind":"call","name":"print","args":"\"Measure current tile:\", measure()","children":[]},{"kind":"call","name":"print","args":"\"Hay inventory:\", num_items(Items.Hay)","children":[]},{"kind":"call","name":"print","args":"\"Carrot cost:\", get_cost(Entities.Carrot)","children":[]},{"kind":"call","name":"print","args":"\"Ticks / time:\", get_tick_count(), get_time()","children":[]},{"kind":"call","name":"print","args":"\"Drone capacity:\", num_drones(), max_drones()","children":[]},{"kind":"for","name":"","args":"direction in [North, East, South, West]","children":[{"kind":"call","name":"print","args":"\"Movement probe\", direction, can_move(direction)","children":[]}]},{"kind":"function","name":"","args":"drone_probe()","children":[{"kind":"code","name":"","args":"return (get_pos_x(), get_pos_y())","children":[]}]},{"kind":"if","name":"","args":"RUN_MUTATING_TESTS and num_unlocked(Unlocks.Megafarm)","children":[{"kind":"code","name":"","args":"worker = spawn_drone(drone_probe)\nif worker is not None:\n    print(\"Spawned drone\", worker)\n    print(\"Drone X / Y / position:\", get_drone_pos_x(worker), get_drone_pos_y(worker), get_drone_position(worker))\n    print(\"Drone finished:\", has_finished(worker))\n    print(\"Drone result / wait:\", wait_for(worker))","children":[]}]},{"kind":"if","name":"","args":"RUN_MUTATING_TESTS","children":[{"kind":"code","name":"","args":"# The following section changes the farm and is disabled by default.\nchange_hat(Hats.Straw_Hat)\nif can_move(North):\n    move(North)\nif can_harvest():\n    harvest()\ntill()\npuddle()\ntill()\nplant(Entities.Carrot)\nif num_items(Items.Water) > 0:\n    use_item(Items.Water)\nif num_items(Items.Fertilizer) > 0:\n    use_item(Items.Fertilizer)\nplant(Entities.Bush)\nif num_unlocked(Unlocks.Mazes):\n    use_item(Items.Weird_Substance, 2)\nscarecrow()\nswap(East)\nif num_unlocked(Unlocks.Dinosaurs):\n    change_hat(Hats.Dinosaur_Hat)\n    change_hat(Hats.Straw_Hat)\n# clear() resets plots, buildings, maze, drone position and clocks.\nclear()","children":[]}]}]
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
if RUN_MUTATING_TESTS and num_unlocked(Unlocks.Megafarm):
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
    clear()$verdant_source$,64,80,820,1080,false,
      coalesce((select max(z_index) + 1 from public.player_scripts where user_id = owner_id),1));
  end if;
end $$;
