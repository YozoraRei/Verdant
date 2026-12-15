# Verdant — Performance Optimization Notes

> Scope: branch `feat/bee-flower-system`  
> Status: investigation notes and implementation plan only. No gameplay or renderer code is changed by this document.  
> Evidence level: static source inspection; no browser profiling, benchmark, typecheck, lint, or production build has been run for this review.

## 1. Goals and non-goals

### Goals

- Reduce avoidable CPU work in the farm simulation and snapshot-to-scene synchronization.
- Reduce Babylon.js scene setup cost, mesh count, draw calls, and per-frame JavaScript allocations.
- Preserve the existing Game Core as the sole owner of gameplay state and bee AI.
- Make performance work measurable and independently reversible.

### Non-goals

- Do not change crop growth rates, water decay, bee movement speed, collection duration, honey capacity, pollination rules, yields, API behavior, or random gameplay outcomes.
- Do not move authoritative simulation logic into React or Babylon.js.
- Do not trade simulation accuracy for lower update frequency without an explicit product decision.

## 2. Current observations

The findings below are based on the branch source as inspected, primarily:

- `apps/web/src/game-core/farm/farm-state.ts`
- `apps/web/src/components/FarmScene.tsx`
- `apps/web/src/hooks/useDroneRuntime.ts`

The configured farm on this branch is 32×32 (1,024 tiles).

### 2.1 Babylon.js scene setup and object count

**Observation**

- `buildFarm()` creates a soil block, grass cap, and coordinate-label plane for every tile.
- Each coordinate label creates its own `DynamicTexture` and `StandardMaterial`; labels are disabled initially but are still created during scene setup.
- Scene setup later creates a further soil-top mesh for every tile in `groundCaps`.
- Boundary pebbles are additional meshes.
- Crop, hive, and bee models are managed separately.

**Potential impact**

A large number of independent meshes and per-tile textures increases scene initialization work, memory use, and renderer bookkeeping. Disabled labels still incur their creation and resource costs.

**Candidate changes**

1. Create coordinate labels and their textures/materials only when debug labels are first enabled; reuse them while enabled and dispose them with the scene.
2. Investigate merging static terrain geometry or using thin instances for repeated geometry/material combinations.
3. Keep interactive/pickable soil geometry compatible with the existing tile-selection behavior. A terrain merge must not silently break picking or tile identity.
4. Measure whether both the soil block and soil-top cap are required as separate renderables before changing their representation.

**Risk / validation**

- Lazy labels: low gameplay risk; verify F12 toggling, repeated toggling, cleanup, and texture disposal.
- Terrain merging/instancing: medium-to-high rendering and interaction risk; verify tile picking, hover outline, camera behavior, material appearance, and all ground states.

### 2.2 Snapshot synchronization scans every tile

**Observation**

- `syncFarm()` is registered on `scene.onBeforeRenderObservable`, so its guard is evaluated on every rendered frame.
- It returns early when the snapshot object identity is unchanged.
- When a new snapshot arrives, it iterates over every tile.
- Crop meshes already have a `cropModelKeys` cache, but grass/soil caps still receive `setEnabled()` calls for every tile in each changed snapshot.

**Candidate changes**

1. Add a per-tile ground-state cache and call `setEnabled()` only when a tile's ground value changes.
2. Consider a dirty-tile/change-set contract between FarmState and the renderer if profiling shows full snapshot scans are material.
3. Keep a full synchronization path for initial scene creation and recovery/re-attachment.

**Risk / validation**

A dirty-tile contract can become stale if any mutation path forgets to mark a tile dirty. Cover planting, harvesting, tilling, watering, fertilizer, pollination, crop ripening/death, grass regrowth, and any future tile mutation. The snapshot remains the source of truth.

### 2.3 Farm simulation iterates all tiles during each step

**Observation**

In `FarmState.#step()`, every tile is visited to check crop growth and apply water decay. Growth work is conditional, but the traversal and water-decay calculation are still performed for every tile.

**Candidate changes**

1. Profile this loop before adding more complex data structures.
2. If it is a demonstrated bottleneck, maintain indexes for tiles with growing entities and/or non-zero water.
3. Update indexes at every mutation point, including growth completion, planting, removal, watering, fertilizer, tilling, pollination, and grass regrowth.
4. Preserve elapsed-time calculations and the exact order of state transitions.

**Risk / validation**

Medium-to-high correctness risk because indexes must stay synchronized with tile state. Do not skip simulation time or quantize growth/water updates merely to reduce work.

### 2.4 Bee flower lookup scans the complete farm

**Observation**

- `#findForageFlower()` scans all tiles and builds a new array of flower positions whenever a searching bee needs a new forage target.
- `#stepBees()` also looks up each bee's hive with an array `.find()`.
- `#beehiveAt()` uses another linear search through the hive array.

**Candidate changes**

1. Maintain a flower-position index, updated when a flower is planted, removed, harvested, replaced, or otherwise ceases to be forageable.
2. Preserve the current row-major candidate ordering (tile index order) so random selection maps to the same candidate ordering.
3. Maintain hive lookup maps by ID and, if useful, by tile index.
4. Keep the public snapshot representation unchanged unless a separate API change is approved.

**Risk / validation**

The flower index must include exactly the same eligible entity types as `#flowerAt()` / `#findForageFlower()`. Preserve random-number call count and ordering in bee search paths, including the no-flower fallback, to avoid unintentionally changing deterministic simulations.

### 2.5 Small per-frame allocations in bee rendering

**Observation**

For each bee, the renderer creates a temporary array with `[...parts.yellow, parts.brown]` before assigning rotations.

**Candidate change**

Assign rotations directly to the three meshes or iterate over a stable tuple without allocating a new array per bee per snapshot synchronization.

**Risk / validation**

Low risk. Confirm all three bee parts retain identical orientation behavior.

### 2.6 Snapshot construction cost

**Observation**

`#buildSnapshot()` maps all tiles and creates new tile/entity snapshot objects, copies inventory, and maps hive/bee state whenever `#publish()` runs.

**Candidate change**

If profiling identifies snapshot construction as significant, consider structural sharing for unchanged tile snapshots while continuing to publish a new top-level snapshot on state changes.

**Risk / validation**

Medium risk. Snapshots must remain immutable from consumers' perspective. Never expose mutable Game Core tile/entity objects to React or Babylon.js. Verify `useSyncExternalStore` receives a stable snapshot between publishes and a new snapshot after each publish.

### 2.7 Tree-neighbor slowdown

**Observation**

`#slowdown()` checks the four orthogonal neighbors for each growing tree during a step.

**Candidate change**

Only consider caching neighbor counts if profiling demonstrates this calculation is significant. If implemented, update affected neighboring tree counts whenever a tree is planted, removed, or changes type.

**Risk / validation**

Medium risk due to neighbor invalidation. The current no-wrap-around orthogonal-neighbor rule must remain unchanged.

## 3. Recommended implementation order

### Phase 0 — Establish a baseline

- Profile scene initialization time, steady-state frame time, scripting/CPU time, and memory.
- Record Babylon.js active mesh count and draw calls if available in the current debug tooling.
- Use repeatable scenarios: empty farm, many crops, many flowers, one hive, and multiple hives/bees.
- Record browser, device, viewport, farm contents, and run duration.
- Compare median and high-percentile frame times over the same workload; do not rely on a single FPS reading.

### Phase 1 — Low-risk changes

- Lazy-create debug coordinate labels.
- Cache each tile's rendered ground state.
- Remove the per-bee temporary array allocation.
- Add direct hive lookup maps while preserving the existing arrays/snapshot shape.

### Phase 2 — Indexed simulation lookups

- Add a flower index with row-major ordering.
- Add tests or deterministic checks for index maintenance across all flower lifecycle operations.
- Add dirty-tile tracking only if Phase 0/1 measurements show snapshot synchronization is still expensive.
- Consider growing-tile and wet-tile indexes only after profiling the simulation loop.

### Phase 3 — Rendering architecture

- Prototype static terrain merging or thin instances in isolation.
- Preserve tile picking and hover feedback.
- Compare visual output, initialization cost, memory, active mesh count, draw calls, and frame time.
- Adopt only if the measured improvement justifies the added complexity.

### Phase 4 — Snapshot optimization

- Consider structural sharing only after measuring snapshot construction and React subscription costs.
- Keep snapshots immutable and renderer-independent.

## 4. Gameplay and architecture invariants

Any performance change must preserve all of the following:

- Game Core remains authoritative for farm, inventory, progression, bee state, and bee AI.
- Babylon.js remains a presentation layer and does not decide bee targets, collection, honey deposits, or pollination.
- Crop growth duration, water decay, fertilizer effect, tree slowdown, and pumpkin/cactus/sunflower rules remain unchanged.
- Bee speed, collection duration, hive assignment, capacity limits, return behavior, and honey production remain unchanged.
- Pollination remains one-time per eligible flower planting, with the existing growth and harvest bonuses.
- Random behavior and injectable random-source semantics remain stable. In particular, an optimization must not accidentally alter the number/order of random draws.
- Tile selection, hover outline, debug controls, camera pan/zoom, and scene cleanup continue to work.
- Snapshot consumers cannot mutate Game Core state.

## 5. Verification checklist

For each implementation phase:

- [ ] Run typecheck.
- [ ] Run lint.
- [ ] Run production build.
- [ ] Add/execute deterministic Game Core checks for affected behavior.
- [ ] Verify planting, harvesting, tilling, watering, fertilizer, crop ripening, and grass regrowth.
- [ ] Verify bee search with and without flowers, multiple hives, full hives, and bees already carrying pollen.
- [ ] Verify pollination and harvest bonuses.
- [ ] Verify renderer picking, hover outline, F12 labels, pan/zoom, resize, and disposal.
- [ ] Repeat the same benchmark scenarios used for the baseline.
- [ ] Record before/after measurements and any trade-offs.

**Current verification status:** none of the performance changes in this document have been implemented or benchmarked. This document is a review and plan, not evidence of an achieved performance improvement.

## 6. Decision log

| Topic | Current decision |
|---|---|
| First implementation target | Phase 1 low-risk changes |
| New performance branch | Not created as part of this documentation-only update |
| Changes to gameplay timing/logic | Out of scope |
| Terrain instancing/merging | Investigate only after baseline; preserve picking |
| Dirty-tile and simulation indexes | Conditional on profiling and complete mutation coverage |
| Benchmark evidence | Required before claiming improvement |

## 7. Source locations reviewed

- `apps/web/src/game-core/farm/farm-state.ts` — tile stepping, growth, water decay, flower lookup, bee stepping, hive lookup, snapshot creation.
- `apps/web/src/components/FarmScene.tsx` — scene construction, per-tile labels/meshes, snapshot synchronization, crop/hive/bee models, pointer picking.
- `apps/web/src/hooks/useDroneRuntime.ts` — Game Core/runtime ownership and React external-store subscriptions.
