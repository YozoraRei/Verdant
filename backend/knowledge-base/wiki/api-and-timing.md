# TFWR API and timing

Source URL: https://thefarmerwasreplaced.wiki.gg/wiki/Available_Functions
Additional source: https://thefarmerwasreplaced.wiki.gg/wiki/Tooltips_Code

## Drone movement

`move(direction)` moves one tile in North, East, South or West. The farm wraps at its edges. It returns `True` when movement succeeds and `False` otherwise. A successful action costs 200 ticks; a failed action costs 1 tick. `can_move(direction)` checks whether movement is possible and costs 1 tick.

## Sensing

`get_pos_x()` and `get_pos_y()` return the drone coordinates. X increases East from the West edge; Y increases North from the South edge. `get_world_size()` returns the side length of the square farm. `get_entity_type()` reports the entity under the drone or `None`; `get_ground_type()` reports the ground. `get_water()` returns a level between 0 and 1.

## Farming actions

`harvest()` removes the entity under the drone. It returns a boolean and costs 200 ticks when an entity is removed, otherwise 1 tick. `can_harvest()` checks whether the entity is ready and costs 1 tick. `plant(entity)` attempts to plant and returns a boolean; successful planting costs 200 ticks, failed planting 1 tick. `till()` changes Grassland to Soil and Soil to Grassland; wiki reference says it costs 200 ticks.

## Items and measurements

`use_item(item, n=1)` attempts to use supported items, including Water and Fertilizer; success costs 200 ticks and failure 1 tick. `measure()` has entity-dependent behavior: sunflower petals, cactus size, pumpkin identifier, or treasure/apple coordinates. `num_items(item)` returns inventory quantity. `get_cost(thing)` returns a dictionary of costs for entities or unlocks. `num_unlocked(thing)` checks whether a thing is unlocked.

## Timing

`get_tick_count()` returns ticks performed since execution began and is documented as a zero-tick query in the wiki. `get_time()` returns elapsed game time in seconds. Wiki pages may differ in whether a query is described as costing 0 or 1 tick; use the specific current page and Verdant code when explaining an implementation detail.

## Multi-drone API

The wiki documents `spawn_drone(function, *args)`, `num_drones()`, `max_drones()`, `has_finished(drone)` and `wait_for(drone)`. A spawned drone runs a function with copied arguments and disappears after finishing. Do not assume Verdant implements all wiki behavior; consult the Verdant implementation notes and source.
