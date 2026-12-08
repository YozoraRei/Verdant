# Livestock & World Expansion

This document records the MVP behavior and implementation assumptions for
`feat/livestock-world-expansion`. The Game Core remains authoritative; the
Babylon scene renders snapshots only.

## Terrain and crops

- Terrain identifiers are `grassland`, `soil`, and `water`.
- `till()`: Grassland -> Soil, Soil -> Grassland, Water -> Soil.
- `puddle()`: Grassland/Soil -> Water, Water -> Grassland.
- Both commands affect only the current tile and clear its entity.
- Wheat and Carrot require Soil; Pumpkin continues to require Soil; Rice requires Water.
- Wheat and Rice use the shared crop lifecycle. Their MVP growth times are 5s and 6s respectively; both have zero planting cost because Verdant has no seed/economy loop in this scope.

## Buildings and livestock

Commands:
- `build(barn)`, `build(henhouse)`
- `add_animal(cow|sheep|pig|chicken|duck)`
- `feed()`, `slaughter(animal)`

Implementation rules:
- Barn accepts Cow, Sheep and Pig. Henhouse accepts Chicken and Duck.
- Buildings merge only with orthogonally adjacent buildings of the same type.
- Each connected building tile adds 2 animal capacity and 10 shared product-storage capacity.
- Production and reproduction efficiency increase by 10% per additional connected building tile, capped at 30%.
- `add_animal()` has no acquisition cost; this avoids introducing a shop or economy system.
- `feed()` feeds the first hungry animal whose required food is available and consumes one unit: Wheat for Cow/Sheep, Carrot for Pig, Rice for Chicken/Duck.
- Feeding keeps an animal productive for 1,200 world ticks (60 game seconds). Cow produces Milk, Sheep Wool, and Chicken/Duck Eggs every 600 fed ticks (30 game seconds), adjusted by building efficiency. Pig has no passive product.
- `slaughter(animal)` removes one matching animal and stores one corresponding meat item. It is not passive production.
- Reproduction is autonomous and random; there is no player-facing `breed()` command. Each connected pen/species group tracks how long its breeding conditions have continuously remained satisfied. The per-tick chance is derived from the former 1% per-second base chance, ramps over 1,960 eligible ticks (98 game seconds), and caps at the per-tick equivalent of 50% per second; losing food, free capacity, a compatible adult pair, or population headroom resets that group's timer. The default 4×4 demo pen starts with two adults and leaves spare capacity for offspring. A successful pair consumes one unit of its species food (Hay for Cow/Sheep, Carrot for Pig, Rice for Chicken/Duck), creates one baby, and applies a 2,400-tick cooldown adjusted by building efficiency. Both parents and the offspring begin on cooldown.
- Food availability, free pen capacity and the species-wide population cap are checked before reproduction. Product storage is checked before committing production changes.

These numeric rates and costs are MVP balancing assumptions, not TFWR rules.

## Maze adaptation

Verified TFWR behavior used as the reference:
- Weird Substance on a Bush creates an n x n hedge maze without upgrades.
- Maze cells are bounded by hedges; `move()` fails at a wall and `can_move()` probes it.
- `get_entity_type()` reports Hedge except on Treasure.
- `measure()` returns the treasure's absolute (x, y) coordinates.
- Harvesting Treasure pays Gold equal to maze area. Harvesting another maze cell destroys the maze without payout.
- Reusing Weird Substance on Treasure pays the area again, relocates Treasure and can remove walls, creating loops; relocation is capped at 300.

Verdant adaptation:
- Maze walls are stored as symmetric cell-edge data in Game Core, not inferred by the renderer.
- A fresh maze is generated with randomized depth-first search, producing a connected, loop-free maze.
- The maze must fit inside the remaining farm bounds from its origin. No arbitrary 12-cell size cap is imposed.
- Reuse removes selected internal walls symmetrically with a 12% per-edge chance. This is an implementation tuning value; TFWR documents that walls may be removed but does not publish a probability.
- Verdant currently has no Maze upgrade-level model, so TFWR upgrade multipliers are not simulated.
- Python receives `measure()` as a two-element list, which supports ordinary tuple unpacking (`x, y = measure()`).

## Testing

The focused Game Core tests use Node's built-in test runner with Node 22 type stripping:
`pnpm test`.

The workflow also runs typecheck, tests, lint and production build. Browser E2E coverage is not part of the current repository test setup.
