# Verdant implementation scope versus TFWR

Source URL: https://github.com/YozoraRei/Verdant/blob/feature/ai-tutor-gemini-rag/Legacy/docs/references/tfwr-verification.md

## Authority order

For questions about what currently works in Verdant, prefer the live source code and the verification matrix. For original TFWR rules, use the linked TFWR wiki pages. Clearly label the difference between the two.

## Implemented areas recorded by the verification matrix

The matrix records implementation paths for 400 world ticks per second; grass regrowth; Bush, Tree, Carrot, Pumpkin, Sunflower and Cactus growth/harvest; water and fertilizer growth effects; tree-neighbor slowdown; pumpkin death and giant-pumpkin grouping/yield; sunflower petal and multi-flower bonus; cactus size and sorted-chain harvest; ground toggling; planting eligibility; inventory costs; and harvest effects. These are implementation claims, not proof that every edge case matches TFWR.

## Unverified or inferred values

The matrix flags base yields for Grass, Bush, Carrot and Sunflower; carrot and pumpkin planting costs; fertilizer passive-income amount; some unlock-gating semantics; some giant-pumpkin grouping cases; sunflower follow-up behavior; adjacency wrapping; and water drying variance. `farm-entities.ts` marks uncertain fields with `unverified`.

## Not implemented or unsupported

The matrix lists Polyculture and `get_companion()`, more than two simultaneous drones, maze generation/hedge obstacles/treasure gameplay, Dinosaur/Apple gameplay, Infection/Weird Substance mechanics, hats and upgrade levels, and runtime APIs such as `clear`, `reset`, `set_world_size`, `set_execution_speed`, `unlock` and `simulate` as absent or unsupported in the current scope. Check current source before making a claim because the matrix is a dated snapshot.

## Multiple drones

Verdant has a multi-drone API path including `spawn_drone`, `num_drones`, `max_drones`, `has_finished` and `wait_for`. It currently caps simultaneous drones at two according to the matrix. Child drones have independent logical positions and Python workers while sharing farm and progression state. Race-condition outcomes and exact TFWR timing parity require focused tests.

## Python language support

Verdant uses a Python runtime/editor integration. Research nodes that teach language features are lessons; standard Python syntax is not locked behind research. The research tree says importing modules is disabled and directs players to the Game API instead. Use `python-vocabulary.ts` and the runtime bootstrap as the allowlist for supported editor/runtime features.

## Important tutor rule

Fairy must not infer current farm state, drone position, inventory, unlocks, code contents or player progress. It can only use details explicitly supplied in the player's current message/context and static reference material retrieved here.
