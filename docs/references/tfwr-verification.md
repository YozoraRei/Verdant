# TFWR fidelity: verification matrix

> TFWR reference notes were checked on 2026-12-01. This implementation assessment reflects feature/gameplay-engine-rework as of 2026-12-14. It distinguishes reference evidence from Verdant-specific choices and does not claim complete behavioral equivalence.

## How to read this matrix

- **Reference-confirmed:** the recorded TFWR reference describes the rule/value.
- **Implemented in Verdant:** a corresponding Game Core/FarmState/Game API path exists.
- **Unverified in Verdant:** the source marks a value or interpretation uncertain, or recorded reference evidence conflicts.
- **Not implemented:** the relevant mechanic/API is absent or explicitly unsupported.
- **Verdant-specific:** a deliberate local design or simplification, not a verified TFWR rule.

A reference-confirmed rule can still be only partially implemented in Verdant. Entity identifiers and research labels do not prove that the associated game system is playable.

## Time and execution model

The code keeps two independent clocks:

- **Execution units:** TICKS_PER_SECOND = 400 is the legacy conversion ratio for Game API execution units. Successful actions cost 200 units; failed actions and non-free queries cost 1. One Power lasts 30 successful actions (6,000 execution units). These units do not drive autonomous crop growth.
- **World ticks:** Verdant advances autonomous simulation at 20 TPS (50 ms per tick). get_time() reports world time; get_tick_count() reports Run execution units.

The fixed 20 TPS world clock, accumulator/backlog behavior and pause-on-hidden-tab policy are Verdant simulation decisions. Do not conflate them with the 400 execution-unit conversion ratio.

## Current world and runtime shape

- The active farm is a fixed **32×32** grid. get_world_size() reports 32. Dynamic world resizing and TFWR-style farm expansion are not implemented.
- Farm edges wrap for movement; maze hedges block movement while a maze exists.
- Normal Run uses one Pyodide Worker and one Python interpreter for root and child Drone tasks.
- Step mode remains a compatibility path using Worker-per-Drone RPC and SharedArrayBuffer controls.
- Normal Run caps the fleet at 8 total Drones including the root; Step mode caps it at 3 total Drones. The Megafarm base unlock costs 2,000 Gold.

## Implemented behavior with reference support

Current source contains implementation paths for:
- Grass regrowth; Bush, Tree, Carrot, Rice, Pumpkin, Sunflower and Cactus growth/harvest behavior.
- Tree-neighbor growth slowdown.
- Pumpkin maturity/death and giant-pumpkin grouping/yield.
- Sunflower petal values and multi-flower bonus rule.
- Cactus size and sorted-chain harvest behavior.
- Water level and growth-speed effects; fertilizer growth-time reduction; Power affecting execution pacing.
- Ground toggling, planting eligibility, inventory costs and harvest effects.
- Maze generation from Weird Substance on a Bush, Hedge movement blocking, Treasure discovery and Gold rewards.
- Beehives, autonomous bees, flower forage/pollination and honey production.
- Research prerequisites and inventory-cost transactions through the Research Tree/Game Core.

These are implementation claims, not independent proof that every edge case matches TFWR. Focused scenario tests are still required before calling each mechanic fully faithful.

## Explicitly unverified or inferred in source

The current source flags or the reference notes identify uncertainty in:
- Base yields for Grass, Bush, Carrot and Sunflower.
- Grass research level-1 cost: the Grass page table shows 300 Hay while Unlocks_Data lists 100 Hay; Verdant currently uses the Unlocks_Data value (100 Hay) pending in-game verification.
- Carrot and Pumpkin planting costs: the code-derived cost table conflicts with the wiki's own get_cost() example.
- Fertilizer passive-income amount.
- Some unlock-gating semantics for query APIs/items.
- Some giant-pumpkin grouping behavior outside the documented all-ripe square case.
- Some sunflower bonus follow-up behavior.
- Edge wrapping for adjacency calculations versus movement/measurement.
- Water drying variance: current code uses deterministic decay rather than random variance.
- Exact TFWR parity for maze generation, treasure relocation and bee/pollination edge cases.

The source of truth for uncertainty flags is farm-entities.ts (EntityDefinition.unverified) plus comments in Game Core and the reference notes.

## Verdant-specific behavior and tuning

- Grass research doubles Hay yield. The 2× multiplier is provisional Verdant economy tuning, not a verified TFWR numeric value.
- Speed research reduces committed action animation wait by 1.5×. Power doubles action animation speed while available; the multipliers combine. Neither changes the world tick rate.
- Player Configuration starts with the free Loops root and 200 Hay. Developer Sandbox is explicitly opt-in via ?sandbox=1.
- The fixed 32×32 farm, 20 TPS autonomous world clock, cooperative scheduler batching and one-interpreter Normal Run model are Verdant implementation decisions.
- clear() costs 200 execution units but preserves inventory and research while resetting plots, hive/bee/maze state, the calling Drone and Run clock; this differs from TFWR clear(), which removes farm contents and resets the Drone appearance.
- Research costs are charged by the Research Tree UI and the unlock() API (after Auto_Unlock). get_cost(thing) reports both entity planting costs and research unlock costs; already unlocked nodes return an empty dict.

## Not implemented or intentionally out of active scope

- Polyculture and get_companion().
- Dinosaur/Apple gameplay and Hats.
- Weird Substance infection toggling on non-Bush plants; Verdant currently uses Weird Substance for maze creation/reuse only.
- Dynamic world resizing, set_world_size, set_execution_speed, and simulate/leaderboard runs. The unlock() API is available after researching Auto_Unlock.
- Leaderboards and upgrade levels beyond the implemented one-time Speed/Grass effects.
- Livestock actions/products (add animal, feed, butcher, pen queries); livestock remains future scope. Bees and beehives remain active gameplay.
- Server-authoritative saves, accounts, competitive scoring and cloud persistence.
- Fairy AI Tutor; it is a later product milestone.
- A standalone Lesson/Mission subsystem; the roadmap assigns contextual learning guidance to Fairy.

clear() is implemented and resets plots, beehives, bees, maze, Drone position and clocks while preserving inventory quantities. It should not be listed as a missing API.

## Multiple Drones

### Normal Run

- One Pyodide Worker and one Python interpreter serve the root Drone and child Drone tasks.
- Each Drone has its own continuation/generator frame, task ID, status and AbortSignal.
- Python heap and module globals are shared. This is task/frame isolation, not process or interpreter memory isolation.
- Game API requests are serialized through a FIFO dispatch queue to preserve FarmState commit order.
- The cooperative scheduler batches at most 32 continuation steps per Worker turn before yielding to the event loop.
- Root counts toward the maximum of 8 total Drones.
- A failed task does not automatically cancel independent children or siblings. Stop/reset cancels the fleet. A detected wait_for dependency cycle cancels only a task participating in that cycle and fails the caller.

### Step mode compatibility path

- Step mode uses Worker-per-Drone RPC with SharedArrayBuffer controls.
- The total cap is 3 Drones including root.
- Arguments/globals are transferred through the compatibility serialization path; non-serializable Python objects and imported module environments are limited.
- Do not treat Step mode and Normal Run as equivalent isolation or scheduling models.

### Known differences and limits

- This is cooperative scheduling, not OS threads or hard preemption. A long synchronous Python/native operation can occupy the Worker until it returns.
- Game API dispatch remains sequential. Independent task execution does not mean shared-world writes commit concurrently.
- Drone movement has no tile reservation/collision lock; player programs must coordinate when writing to the same plot.
- Compiler support is limited to the documented Python subset; dynamic metaprogramming and some suspension contexts are unsupported.

## Product implications

1. Keep TFWR-confirmed mechanics distinct from inferred values and Verdant-specific design choices.
2. Add deterministic scenario tests for pumpkin grouping, cactus chains, sunflower bonuses, tree adjacency, water/fertilizer, maze rules and bee pollination.
3. Keep the Normal Run shared-interpreter boundary explicit in product and developer documentation.
4. Do not claim TFWR fidelity for mechanics whose costs, yields or edge cases remain flagged.
5. Do not expose a Game API or research node as playable until its handler and tests exist.

## Reference pages recorded for the 2026-12-01 review

The research notes consulted: Tooltips Code, Entities, Items, Unlocks, Plant growth, Entity Planting Costs, Pumpkins, Cactus, Trees, Sunflowers, Carrots, Grass, Watering, Polyculture, Execution Details and Timing on the TFWR wiki. Community Steam guides were used only as cross-checks.

Primary reference site: https://thefarmerwasreplaced.wiki.gg/
