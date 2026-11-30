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

## Implemented API

| Group | Function | Unlock (research node) | Notes |
| --- | --- | --- | --- |
| core | `move(direction)` | Expand | wraps around the farm edges, returns `True` |
| core | `get_world_size()` | Expand | farm must be square |
| core | `get_pos_x()`, `get_pos_y()` | Senses | |
| farming | `can_harvest()` | Senses | tile has a fully grown entity |
| farming | `harvest()` | Grass | `False` and no change if nothing is ready |
| farming | `plant(entity)` | Plant (+ the entity's own node) | `False` if occupied, wrong ground, or unaffordable |
| farming | `till()` | Carrots | toggles grassland ↔ soil, clears the tile |
| farming | `get_entity_type()`, `get_ground_type()` | Senses | |
| advanced | `num_items(item)` | Senses | reads the real inventory |

Constants: `North East South West`, `Entities.{Grass,Carrot}`, `Grounds.{Grassland,Soil}`, `Items.{Hay,Wood,…,WeirdSubstance}`.

**Not implemented (no real game logic behind them yet):** `can_move` (the farm wraps, so there is nothing that can block a move), `measure`, `get_companion`, `spawn_drone`.

## Farm simulation (`game-core/farm`)

Square grid of tiles (default 4×4, `DEFAULT_FARM_BOUNDS`; the renderer and Game Core both read it); each has a ground (`grassland`/`soil`) and at most one entity. Time is a deterministic tick counter advanced by action costs, never by the wall clock. Grass is on every grassland tile from the start and regrows after harvest (3 ticks); a carrot needs soil, costs 2 hay, grows for 6 ticks and yields 2 carrots. All numbers live in `farm-entities.ts` and are tunable design values, not TFWR parity claims.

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
