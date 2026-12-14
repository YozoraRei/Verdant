# Verdant Game API

Everything player Python can call is declared in `apps/web/src/game-core/api/definitions.ts` and registered by `GameApiRegistry`. The Worker bootstrap, editor autocomplete and API descriptors are derived from this registry.

## Adding an API

Append one `GameApiDefinition` to `DEFINITIONS`:

```ts
{
  name, group: "core" | "farming" | "advanced",
  kind: "action" | "query", summary, params, returns,
  unlock: { kind: "research", node: "Senses" } | { kind: "always" },
  ticks, handler
}
```

- Handlers validate/commit through Game Core and return an optional animation effect; they do not touch Python or Babylon renderer objects.
- Actions advance game time and may animate; queries do not mutate farm state.
- New parameter types require a matching registry/parser/manifest implementation.
- `unlock.node` must reference a node in the research tree.

## Implemented API surface

The API table below describes registered Game API functions, not a claim that every TFWR API or every entity system is implemented. Exact tick costs and behavior should be read alongside [the TFWR verification matrix](references/tfwr-verification.md).

| Group | API | Unlock | Behavior |
|---|---|---|---|
| core | `clear()` | Always | Clears plots, beehives, bees and maze; resets the current Drone and Run clock, preserves inventory, costs 200 units |
| core | `move(direction)` | Expand | Moves one tile; wraps at farm edges and respects maze hedges |
| core | `can_move(direction)` | Expand | Checks farm-edge wrapping and maze hedge blocking |
| core | `get_world_size()` | Expand | Returns the fixed farm width (32) |
| core | `get_pos_x()`, `get_pos_y()` | Senses | Drone coordinates |
| farming | `can_harvest()` | Senses | False for unripe entities and dead pumpkins |
| farming | `harvest()` | Grass | Harvests the current entity, including hive honey and maze treasure |
| farming | `plant(entity)` | Plant plus entity-specific node | Plantable entities only; checks occupancy, ground and inventory |
| farming | `build(beehive)` | Plant | Places a hive; bees forage flowers, pollinate and produce honey autonomously |
| farming | `till()` | Carrots | Toggles grassland and soil |
| farming | `puddle()` | Carrots | Toggles the current tile between water and grassland |
| farming | `get_entity_type()`, `get_ground_type()` | Senses | Current tile queries |
| farming | `get_water()` | Watering | Water level from 0 to 1 |
| farming | `use_item(item, n=1)` | Item-specific node | Supports Water, Fertilizer and Weird Substance maze creation on a Bush |
| farming | `measure(direction=None)` | Senses | Sunflower petals, cactus size or pumpkin group measure |
| farming | `swap(direction)` | Cactus | Cactus/empty-soil swap behavior |
| advanced | `num_items(item)`, `num_unlocked(thing)` | Senses | Inventory count and boolean research/entity unlock state |
| advanced | `get_cost(thing)` | Costs | Entity planting cost or research unlock cost; empty dict for already-unlocked nodes |
| advanced | `unlock(unlock)` | Auto_Unlock | Purchases a research node through the same validated transaction as the Research Tree UI |
| advanced | `spawn_drone(function, *args)` | Megafarm | Starts a child Drone task with copied arguments and serialized workspace context |
| advanced | `num_drones()`, `max_drones()` | Megafarm | Current and maximum active Drone count |
| advanced | `has_finished(handle)`, `wait_for(handle)` | Megafarm | Check or await a spawned Drone task |
| advanced | `get_drone_position(handle)`, `get_drone_pos_x(handle)`, `get_drone_pos_y(handle)` | Megafarm | Logical tile position of a spawned Drone |
| advanced | `get_tick_count()`, `get_time()` | Timing | Run execution units and autonomous world time |


Constants and namespaces include `North/East/South/West`, `Entities`, `Grounds`, `Items` and `Unlocks`. A namespace member existing does not imply its full gameplay system is simulated.

**Not implemented or unsupported:** `get_companion()`/polyculture, `reset`, `set_world_size`, `set_execution_speed`, `simulate`, hats, dinosaur gameplay, leaderboard/simulation runs and multi-level upgrade stacks. The `unlock()` API is available after researching Auto_Unlock. Livestock APIs and livestock products are absent from the active MVP model and player registry; livestock remains future scope. The `Entities` namespace includes the special IDs `Hedge`, `Treasure` and `Dead_Pumpkin`; they are created or exposed by maze/pumpkin mechanics and cannot be planted through `plant()`. Apple and Dinosaur are not active entity IDs.

## Farm simulation

`FarmState` owns the client-side tile and inventory state. The normal Player Configuration starts with a grass-covered 32×32 farm and a limited research budget; the developer sandbox is opt-in.

Current simulated plantable entities:
- Grass: regrows on grassland.
- Bush: basic wood crop.
- Tree: wood yield and neighbor growth slowdown.
- Carrot and Rice: soil/water crop rules.
- Pumpkin: maturity/death and giant-pumpkin grouping/yield logic.
- Sunflower: petal values and a group bonus rule.
- Cactus: size values and sorted-chain harvest logic.
- Colored flowers: autonomous bee forage targets.

Bees and beehives are active autonomous ecosystem systems. Pollination and honey production are simulated without player-authored bee scripts. Livestock is future scope and has been removed from the active gameplay state, renderer, inventory model, Game API and HUD; no livestock simulation is shipped in this branch.

Water, fertilizer, power/time, crop growth, beehives, autonomous bees, pollination, honey and inventory are modeled. Several base yields and planting costs are explicitly flagged as unverified in source; see the verification matrix. Do not treat the full simulation as a certified clone of TFWR.

## Progression and configuration

The research tree is the source of unlock identifiers, prerequisites and displayed resource costs. `ProgressionState` owns unlock state; Game Core routes research purchases through an atomic FarmState inventory debit before publishing an unlock. Parent prerequisites are enforced.

**Player Configuration (default):**
- Starts with the free `Loops` root and 200 Hay.
- Speed, Expand, Plant and Grass can be purchased from the initial budget; those purchases consume the starting Hay. Speed reduces committed action animation wait by 1.5×, Power doubles action animation speed while available, and Grass doubles Hay yield as provisional Verdant tuning.
- Harvesting Grass then provides a repeatable early resource loop.
- Game API availability follows research unlocks. Python language syntax itself is never gated.

**Developer Sandbox (opt-in):**
- Append `?sandbox=1` to the app URL.
- Starts with all research nodes unlocked and a large test inventory.
- The application labels this mode as `DEVELOPER SANDBOX`.

Research, inventory and scripts are still in-memory only. Durable player saves and server-authoritative progression remain backend milestone work. There is no standalone lesson/mission subsystem; the product roadmap assigns contextual learning guidance to Fairy.

## Errors and runtime limits

See [Python Runtime](PYTHON_RUNTIME.md) for the RPC path, validation order, Run budgets, timeouts, Stop and security boundary. Python exceptions distinguish unknown names, locked APIs, invalid arguments and other Game API errors.

## Editor autocomplete

`src/editor/completion-engine.ts` consumes registry descriptors and the Python vocabulary manifest. It offers Game API suggestions (including locked APIs with unlock hints), directions, registered namespace members and supported Python built-ins/keywords. Tab accepts an active completion; otherwise it indents, and Shift+Tab dedents.

## TFWR fidelity

The source matrix distinguishes direct wiki-supported behavior, code-implemented behavior, inferred/uncertain values and mechanics not implemented. In particular, entity IDs in `Entities` are not proof that mazes, dinosaurs or polyculture are playable.
