# TFWR fidelity: verification matrix

> Checked against the TFWR wiki pages listed below on 2026-12-01. This matrix compares the current Verdant Game Core implementation with the available TFWR reference notes. It is not a claim of complete behavioral equivalence.

## How to read this matrix

- **Reference-confirmed:** the TFWR reference describes the rule/value.
- **Implemented in Verdant:** corresponding code path exists in `FarmState` or Game API.
- **Unverified in Verdant:** source comments/types mark the value or interpretation uncertain, or the reference evidence conflicts.
- **Not implemented:** the relevant TFWR mechanic/API is absent or explicitly unsupported.

A reference-confirmed rule can still be only partially implemented in Verdant. Entity identifiers and research nodes do not prove the associated game system is playable.

## Implemented behavior with reference support

The current code contains implementation paths for:
- 400 ticks per second; successful action timing and minimal failed-action/query tick costs.
- Grass regrowth; Bush, Tree, Carrot, Pumpkin, Sunflower and Cactus growth/harvest behavior.
- Water level and growth-speed effects; fertilizer growth-time reduction; power affecting execution speed.
- Tree-neighbor growth slowdown.
- Pumpkin maturity/death and giant-pumpkin grouping/yield.
- Sunflower petal values and multi-flower bonus rule.
- Cactus size and sorted-chain harvest behavior.
- Ground toggling, planting eligibility, inventory costs and harvest effects.

These are implementation claims, not independent proof that every edge case matches TFWR. The implementation should be tested against reference scenarios before calling the mechanics fully faithful.

## Explicitly unverified or inferred in source

The current source flags or the reference notes identify uncertainty in:
- Base yields for Grass, Bush, Carrot and Sunflower.
- Carrot and Pumpkin planting costs: the code-derived cost table conflicts with the wiki's own `get_cost()` example.
- Fertilizer passive-income amount.
- Some unlock gating semantics for query APIs/items.
- Some giant-pumpkin grouping behavior outside the documented all-ripe square case.
- Some sunflower bonus follow-up behavior.
- Edge wrapping for adjacency calculations versus movement/measurement.
- Water drying variance (current code uses deterministic decay rather than random variance).

The source of truth for the current uncertainty flags is `farm-entities.ts` (`EntityDefinition.unverified`) plus comments in Game Core.

## Implemented only as a Verdant interpretation or simplification

- Random growth times are sampled from ranges, but the surrounding tick integration is Verdant's simulation implementation.
- Water/fertilizer/passive resource behavior includes assumptions where the reference does not specify a fully verified amount.
- Some adjacency, grouping and random behavior is simplified; verify with focused scenarios before claiming exact parity.
- A fixed-size 4×4 farm is used for the current prototype; this is not a complete reproduction of all TFWR world-size/research behavior.

## Not implemented

The current code/docs identify these as absent or unsupported:
- Polyculture and `get_companion()`.
- Drone-count upgrades beyond the current two-drone Verdant cap.
- Maze generation, Hedge obstacles and treasure gameplay.
- Dinosaur/Apple gameplay.
- Infection/Weird Substance mechanics.
- Hats and upgrade levels.
- Runtime APIs such as `clear`, `reset`, `set_world_size`, `set_execution_speed`, `unlock` and `simulate`.
- Full unlock-cost and research-cost enforcement.

## Multiple Drones

The current Verdant implementation includes the core multi-drone API (spawn_drone, num_drones, max_drones, has_finished and wait_for). Spawned Drones have independent logical positions and Python Workers, while FarmState and ProgressionState remain shared. Each child receives copied arguments and globals; API/top-level function references are copied by name, and the Python callable is transferred as a marshalled code object with captured closure values. All Drones are peers: when the original function ends, it stops counting and active children can spawn descendants. Child Drones are rendered and animated as separate meshes.

Known scope differences: Verdant currently caps the farm at two simultaneous Drones, does not implement Megafarm upgrade levels, and does not copy non-serializable Python values or imported-module global environments. Child Drone movement uses independent rendered meshes; non-movement effects do not use the root Drone animation channel. Verify race-condition outcomes in focused scenarios before claiming exact TFWR timing parity.

## Product implications

1. Keep TFWR-confirmed mechanics distinct from inferred values and Verdant-specific design choices.
2. Add deterministic scenario tests for each special rule (pumpkin grouping, cactus chains, sunflower bonuses, tree adjacency, water and fertilizer).
3. Restore automated tests before extending simulation behavior.
4. Do not claim TFWR fidelity for mechanics whose costs/yields or edge cases remain flagged.

## Reference pages recorded for the 2026-12-01 review

The research notes consulted: Tooltips Code, Entities, Items, Unlocks, Plant growth, Entity Planting Costs, Pumpkins, Cactus, Trees, Sunflowers, Carrots, Grass, Watering, Polyculture, Execution Details and Timing on the TFWR wiki. Community Steam guides were used only as cross-checks.

Primary reference site: https://thefarmerwasreplaced.wiki.gg/
