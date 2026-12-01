# Verdant Game API

Everything the player's Python can call is declared once in `apps/web/src/game-core/api/definitions.ts` and held by `GameApiRegistry`. The worker, the editor autocomplete and the tooltips are all generated from that registry.

## Adding an API

Append one `GameApiDefinition` to `DEFINITIONS`:

```ts
{ name, group: "core" | "farming" | "advanced", kind: "action" | "query", summary,
  params: [{ name, type: "direction" | "entity" | "item", description }],
  returns, unlock: { kind: "research", node: "Senses" } | { kind: "always" }, ticks,
  handler: (ctx, args) => ({ value, effect? }) }
```

- Handlers are synchronous: check, then commit to `ctx.drone` / `ctx.farm`, then return the optional animation `effect`. They never touch Python or the renderer.
- `action` costs ≥ 1 game tick and is animated; `query` is instant and free (enforced at registration).
- No runtime/worker change is needed. A new parameter *type* needs one entry in `PARAM_TYPES`.
- `unlock.node` must exist in the research tree (checked by a test).

## Implemented API (verified against the TFWR wiki, see `references/tfwr-verification.md`)

Tick costs follow TFWR: 400 ticks = 1 s; a successful action costs **200 ticks**, a failed action or a query **1 tick**; `get_tick_count()` and `get_time()` are free.

| Group | Function | Unlock | Notes |
| --- | --- | --- | --- |
| core | `move(direction)` | Expand | wraps at the edges, returns `True` |
| core | `can_move(direction)` | Expand | always `True` (no obstacles without mazes) |
| core | `get_world_size()` | Expand | farm must be square |
| core | `get_pos_x()`, `get_pos_y()` | Senses | |
| farming | `can_harvest()` | Senses | `False` for unripe entities and dead pumpkins |
| farming | `harvest()` | Grass | unripe or dead entity is **destroyed for nothing and returns `True`**; `False` only if nothing is there |
| farming | `plant(entity)` | Plant (+ entity node) | `False` if occupied, wrong ground or unaffordable; dead pumpkins and the grass cover are replaced |
| farming | `till()` | Carrots | toggles ground, clears the tile |
| farming | `get_entity_type()`, `get_ground_type()` | Senses | |
| farming | `get_water()` | Watering | 0..1 |
| farming | `use_item(item, n=1)` | the item's node | `Items.Water` (+0.25/tank), `Items.Fertilizer` (-2 s grow time) |
| farming | `measure(direction=None)` | Senses | petals / cactus size / giant-pumpkin number |
| farming | `swap(direction)` | Cactus | cacti and empty soil only |
| advanced | `num_items(item)`, `num_unlocked(thing)` | Senses | unlocks are 0/1 (no upgrade levels yet) |
| advanced | `get_cost(thing)` | Costs | entities only; returns a dict |
| advanced | `get_tick_count()`, `get_time()` | Timing | free; ticks count from the start of the Run |

Constants use TFWR names: `North East South West`, `Entities.{Apple,Bush,Cactus,Carrot,Dead_Pumpkin,Dinosaur,Grass,Hedge,Pumpkin,Sunflower,Treasure,Tree}`, `Grounds.{Grassland,Soil}`, `Items.{Bone,...,Weird_Substance,Wood}`, `Unlocks.*`.

**Not implemented:** `get_companion` / polyculture, `spawn_drone` and the multi-drone calls, `clear`, `reset`, `set_world_size`, `set_execution_speed`, `unlock`, `simulate`, hats, mazes, dinosaurs, infection (Weird Substance), upgrade levels. `plant` of Hedge/Treasure/Apple/Dinosaur/Dead_Pumpkin and `use_item(Items.Weird_Substance)` / `get_cost(unlock)` raise `GameAPIError` ("unsupported").

## Farm simulation (`game-core/farm`)

Entities are data in `farm-entities.ts` with a `behavior` (grass, crop, tree, pumpkin, sunflower, cactus, remains, special) that `FarmState` switches on. Growth times are random within the wiki ranges (grass 0.5 s, bush 3.2-4.8, carrot 4.8-7.2, tree 5.6-8.4, pumpkin 0.2-3.8, cactus 1.0, sunflower 5.6-8.4 s). Water speeds growth 1x-5x; fertilizer removes 2 s; power doubles execution speed (1 power = 6000 ticks). Trees slow each other (x2 per neighbour), pumpkins die 20% of the time and merge into giant pumpkins (n^3, 6n^2 from n=6), sunflowers pay 8x for the biggest of at least 10, cacti chain-harvest when sorted and pay n^2. Randomness is injectable (`FarmOptions.random`) for tests.

## Progression

The research tree (`progression/research-tree.ts`, drawn by `FarmFeatureLayer`) is the single unlock system. `ProgressionState` owns which nodes are unlocked; `GameCore` asks it before every call. A new player has `Loops`, `Speed`, `Expand` (so only `move` and `get_world_size`). Unlocking requires the parent node and never touches farm state.

- Locked call → `APILockedError: harvest() is locked. Research "Grass" to unlock it.`
- Unknown name → `NameError` in Python (all registered APIs, locked or not, are defined, so the two cases are distinguishable).
- Standard Python is never locked. Tree nodes such as Loops, Variables, Functions, Lists, Dictionaries, Operators, Import, Utilities and Debug are display-only.
- **Temporary:** costs shown in the tree are not charged, and clicking an *available* node unlocks it. This stands in for lesson completion (no lesson system exists); a lesson system should call `ProgressionState.unlock`. Charging costs needs a wood source, which the simulation does not have yet.

## Error kinds

| Python exception | Meaning |
| --- | --- |
| `APILockedError` (subclass of `GameAPIError`) | API or entity not unlocked yet |
| `ValueError` | wrong argument value, e.g. `move("x")` |
| `TypeError` | wrong argument count/type |
| `GameAPIError` | other rejection (e.g. Run limit) |
| `NameError` | not a Game API name |
| `ImportError` / `PermissionError` | disabled import / `eval` / `exec` |

## Editor autocomplete and Tab

`src/editor/completion-engine.ts` is a pure function over the registry's `ApiDescriptor[]` and `pythonManifest()`; `CodeEditor` only adapts it to CodeMirror. It offers, from real data only:

- Game API (locked ones too, marked `🔒 locked` with the unlock hint; accepting one just inserts its name, nothing is executed),
- direction constants, namespaces (`Entities`, `Grounds`, `Items`) and, after a dot, only the members of a registered namespace (`plant(Entities.Ca` → `Carrot`),
- Python built-ins and keywords from `python-vocabulary.ts`, verified by a test against CPython and the runtime's removed builtins (so `import`, `eval`, `open`… are never suggested).

Context rules: no suggestions inside comments or strings (including triple-quoted), after a dot on anything that is not a registered namespace, in numbers, or while naming a `def`/`class`/`for` variable. Inside `move(` directions rank first, inside `plant(` `Entities`, inside `num_items(` `Items`.

Tab accepts the open suggestion, otherwise indents (selected lines too); Shift+Tab dedents (`smart-tab.ts`, bound with highest precedence; `indentWithTab` is no longer used).

## Research tree wording

Nodes that teach plain Python (Loops, Debug, Operators, Variables, Lists, Functions, Dictionaries, Import, Utilities) never gate syntax; their descriptions say so and a test enforces it.
