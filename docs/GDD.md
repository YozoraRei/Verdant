# VERDANT — Game Design Document

> **Document status:** Living product/design specification  
> **Version:** 0.1  
> **Updated:** 2026-12-02  
> **Target repository:** `YozoraRei/Verdant`, branch `main`  
> **Product direction:** Code. Automate. Cultivate.

This document records the current agreed product direction and distinguishes design intent from capabilities already implemented in the repository. It is the product-level reference for gameplay, player experience and MVP scope. Technical implementation details remain governed by [Layer Architecture](LAYER-ARCHITECTURE.md), [Python Runtime](PYTHON_RUNTIME.md), [Game API](GAME_API.md) and [Technology Stack](TECH-STACK.md).

---

## 1. Product vision

**Verdant is a programming farm simulation in which players build and manage a living farm, purchase programmable drones, and write Python scripts that automate farm work.**

The core fantasy is not simply controlling one robot to solve a bounded puzzle. Players own a farm, decide how it should operate, and gradually build an automated ecosystem. Their code determines what each drone does; the world also contains autonomous systems, such as bees, that behave according to their own simulation rules.

**Positioning statement:** In TFWR, the central experience is programming a robot to perform tasks. In Verdant, the central experience is programming a set of owned drones to operate a farm ecosystem that the player builds.

### Product pillars

1. **Build Your Farm** — arrange fields, buildings, storage and decorations in a top-down farm environment.
2. **Program Your Drones** — purchase drones and give each drone its own Python script and workspace.
3. **Grow Your Ecosystem** — cultivate crops and support autonomous bees, flowers and honey production.
4. **Learn by Automation** — introduce programming concepts through practical problems, missions and feedback.

### Design principles

- Programming is the main differentiator; farm management gives it context and motivation.
- Keep the number of controllable agent types small. A programmable drone is the player-controlled agent.
- Bees and other explicitly autonomous ecosystem entities do not need player-authored scripts.
- UI actions should handle ordinary management tasks; Python should control the programmable farm work.
- Prefer systemic interactions over a large collection of disconnected mini-games.
- Keep the MVP small enough to complete and verify.
- Clearly distinguish implemented features, planned features and unresolved design decisions.

---

## 2. Target experience and audience

Verdant is aimed at players learning programming fundamentals and players who enjoy automation, simulation and optimization.

The experience should support two complementary motivations:

- **Creative/management motivation:** build a farm, buy equipment, arrange the layout, grow resources and personalize the space.
- **Programming motivation:** write, test, debug and improve scripts; coordinate several drones; observe the consequences in the farm.

The game should not require code for every ordinary UI interaction. Buying an item, placing a building, moving a decoration or selling goods should be available through game UI. Python is used when the player wants to define or automate an agent's behavior.

---

## 3. Core gameplay loop

### 3.1 Main loop

1. **Observe** the farm and identify a task or inefficiency.
2. **Plan** which drone should perform the work.
3. **Program** that drone in its own workspace.
4. **Run** the script and observe the drone act in the farm.
5. **Inspect** execution status, logs, resource changes and errors.
6. **Improve** the script or farm layout.
7. **Earn and spend** resources to expand the farm or purchase more drones.

### 3.2 Supporting management loop

1. Gather resources through farming, ecosystem output, production and missions.
2. Sell surplus goods or fulfil market orders.
3. Spend gold on drones, buildings, upgrades and decorations.
4. Reorganize the farm to improve movement, access and production.
5. Return to programming tasks as the farm becomes more complex.

### 3.3 Programming progression loop

The MVP should guide players through approximately **10–15 progressive learning goals** as they build and automate their farm. These goals are expressed through the farm's real systems and the player's current code, not through a separate authored Lesson/Mission subsystem.

Fairy is responsible for contextual guidance:
- Identify a useful programming concept or farm task from the player's current code and world state.
- Explain the goal and relevant Game APIs without taking control away from the player.
- Offer optional starter snippets or graduated hints.
- Explain runtime errors and the consequences of code execution.
- Help the player inspect whether an intended farm outcome was achieved.

Game Core remains responsible for validating actual state changes and research unlocks. Learning guidance must not grant resources, execute code on the player's behalf, or become the authority for scores and progression.

---

## 4. Farm world and presentation

### 4.1 World direction

The intended player-facing experience is a **top-down farm simulation**, rather than a small floating island that exists only as a programming puzzle board.

The farm should feel like a place the player owns and develops. It can contain fields, flower patches, a hive, storage, production buildings, paths, water features and decorations.

The exact visual treatment (strict 2D, 2.5D or an angled top-down 3D scene) remains an art/UX implementation decision. The current repository uses Babylon.js 8 and a 3D scene; this GDD does not imply that a new renderer has already been implemented.

### 4.2 Spatial simulation

Use a structured spatial model underneath the presentation. A grid/tile representation is suitable for crop plots, building footprints, placement validation and predictable movement. The renderer may present this as a natural-looking farm rather than exposing every cell at all times.

The simulation model should support:

- Farm bounds and coordinates.
- Occupied and placeable cells/areas.
- Building footprints.
- Drone positions and movement.
- Crop plots and entity state.
- Interaction ranges for ecosystem entities and buildings.
- Path/obstacle rules when those mechanics are introduced.

Do not remove the structured spatial model merely to achieve a more natural-looking presentation.

### 4.3 Farm areas

Potential areas include:

| Area | Purpose |
|---|---|
| Crop fields | Planting, growing and harvesting |
| Flower garden | Flowers, bee activity and pollination |
| Hive area | Honey production and bee home |
| Storage | Store harvested goods and materials |
| Production area | Process raw resources into products |
| Livestock area | Future animal husbandry |
| Pond | Future aquaculture |
| Decoration/build area | Personalization and farm layout |

These are world-design categories, not a requirement to create separate scenes or zones in the MVP.

### 4.4 Building and decoration interactions

The player should be able to use UI tools to:

- Purchase available buildings and decorations.
- Place them in valid locations.
- Move or rotate them where supported.
- Remove or sell eligible objects.
- Inspect building state and available interactions.

Placement rules, footprint sizes, prices and refunds need balancing. Avoid making decoration placement a programming task.

---

## 5. Programmable drone system

### 5.1 One programmable agent type

The current product direction uses **Drone** as the single player-programmable agent type.

Do not introduce separate programmable classes such as Farmer Robot, Harvester Robot and Transport Robot for the MVP. Those roles can be expressed through the same drone API and the script the player assigns.

A drone's role is defined by its program, not by a hard-coded job class. Future drone models may differ in stats, capacity, sensors, speed or upgrade paths without requiring separate programming systems.

### 5.2 Ownership and acquisition

Players purchase drones directly through a Drone Shop using in-game gold. This replaces a progression model in which the player unlocks a drone and then spawns it as a temporary puzzle companion.

After purchase:

- The drone becomes part of the player's farm inventory/ownership.
- The drone is placed into the farm according to the acquisition/placement flow.
- The drone receives a stable unique ID.
- The player can open a workspace for that owned drone.
- The drone can be configured, upgraded or sold according to future economy rules.

The exact prices, initial drone count, shop stock and upgrade costs are not yet balanced.

### 5.3 Drone identity and visual distinction

Each owned drone has:

- A stable ID (for example, `drone_01`).
- A visual color/skin used as a quick identity cue.
- A world position and runtime status.
- A script association.
- Optional stats such as battery, speed, capacity or sensor range when those systems are designed.

Color must be consistent across the drone in the world, workspace tab, execution indicator and logs. Color must not be the only identity signal; show a readable drone name/ID and use icons or labels for accessibility.

Color is primarily an identity and UI affordance. Do not assume that each color means a different job or API.

### 5.4 Drone statuses

The UI should eventually distinguish at least:

- **Idle** — no active script execution.
- **Running** — script is active.
- **Paused** — player or runtime has paused execution.
- **Completed** — script reached its end normally.
- **Error** — player code or a game API call failed.
- **Recovering** — runtime infrastructure is being restored.

The precise state machine and transitions belong in the technical design.

### 5.5 Script ownership

The intended rule is **one owned drone, one primary script workspace** for the MVP.

Each drone's source code is saved independently. Selecting another drone changes the active editor context; it must not implicitly stop the other drone's running script.

The editor may internally store scripts as files/documents, but the player-facing model should make the drone-to-script relationship clear. Additional scripts/modules per drone can be considered later; they are not required for the first release.

---

## 6. Code workspace and multi-drone UX

### 6.1 Workspace model

The programming workspace is a multi-drone workspace:

- Each owned drone is represented by a selectable tab/card.
- The drone's identity color is visible on its tab and status indicator.
- Selecting a drone opens that drone's saved Python source.
- Editing one drone's code must not overwrite another drone's source.
- Switching tabs must not stop scripts that are already running.
- A newly purchased drone becomes available in the workspace after ownership is established.

### 6.2 Add/select flow

The **`+` control** in the workspace opens a selector of drones the player already owns that are not currently represented in the open workspace.

This selector is not the Drone Shop:

- **Drone Shop:** purchase a new drone.
- **Workspace `+`:** add/select an already-owned drone's workspace.

If all owned drones already have workspace tabs, the selector should explain that there are no additional owned drones to add and provide a clear route to the Drone Shop if appropriate.

### 6.3 Execution controls

The intended controls are:

- Run selected drone.
- Stop selected drone.
- Run all configured drones.
- Stop all drones.
- Inspect per-drone output and errors.

A global action must report which drones started, stopped or failed. Do not show a single generic “Running” state if individual drones have different states.

### 6.4 Logs and debugging

Logs should be attributable to a drone and include enough context to diagnose problems:

- Drone ID/name and color.
- Timestamp or simulation tick.
- Output from `print()`.
- Game API errors and Python traceback.
- Stop, timeout and recovery reason.
- Script version/hash used for the run.

The workspace should make it easy to move from an error entry to the corresponding drone's editor.

---

## 7. Multi-script execution and Python runtime requirements

### 7.1 Product behavior

The intended player experience is that each drone's script can remain active while other drones' scripts also make progress. This is **concurrent gameplay behavior**; it does not require the implementation to run every Python instruction on a separate CPU thread.

Each drone needs an isolated execution context so that its variables, control flow, status and errors do not accidentally leak into another drone's script.

### 7.2 Scheduler and simulation coordination

The runtime/Game Core design must coordinate:

- Per-drone execution contexts.
- Fair scheduling so one drone cannot starve the others.
- A bounded amount of Python work per scheduling slice.
- Game API action validation and state commits.
- Deterministic ordering of world mutations within a simulation tick.
- Cancellation and Stop behavior.
- Per-drone logs, budgets and error states.

The existing Game API performs synchronous-looking calls through a Worker RPC bridge and waits for action animations. That implementation is currently organized around a single logical drone. Multi-drone execution is a new capability and requires a technical spike before selecting the final scheduling mechanism.

**Important architecture decision still open:** determine whether to use one Pyodide worker with multiple cooperatively scheduled contexts, multiple isolated workers, or another bounded design. Measure memory, responsiveness, cancellation, API-call yielding and failure isolation before committing to a design. Do not assume the existing single-worker synchronous RPC implementation can safely run multiple infinite scripts without changes.

### 7.3 Infinite loops and execution safety

An intentional loop such as `while True` is valid gameplay code. It must not be treated as an error merely because it does not terminate.

The runtime must distinguish a loop that periodically yields through supported Game API operations from a pure Python loop that monopolizes execution.

Required protections:

- Syntax and policy validation before execution.
- Per-drone instruction/action/query budgets.
- A watchdog or hard timeout capable of interrupting a non-yielding script.
- Fair scheduling and bounded execution slices.
- Per-drone Stop and global Stop.
- Runtime health monitoring and recovery.
- Clear user-facing diagnostics for budget exhaustion, timeout and invalid API use.

AST validation can detect some disallowed constructs but cannot prove that arbitrary code will terminate. A watchdog/interrupt mechanism is still required. A Worker protects UI responsiveness but is not a security boundary; client-side state must not be trusted for authoritative scores or competition results.

### 7.4 Save and recovery policy

Player source code must be persisted independently from the in-memory Python interpreter. Runtime restarts must never delete the player's saved script.

Recovery policy:

- **Infrastructure failure** (for example, an unresponsive/crashed Worker): isolate the affected execution context where possible, restore the runtime, reload the latest saved script and retry only under a bounded, explicit recovery policy.
- **Player-code exception** (for example, `NameError` or invalid API usage): stop that drone's script, preserve the source and traceback, and ask the player to correct it. Do not automatically restart forever.
- **Non-yielding loop or budget exhaustion:** interrupt and pause/error the affected drone; explain the cause.
- **Committed game action before failure:** preserve the committed action. Do not blindly replay from the beginning if that could duplicate a harvest, delivery, purchase or other non-idempotent action.

Any automatic retry must be capped and must account for actions that may already have committed. A full runtime restart should not be the default response to an ordinary per-drone code error.

### 7.5 Persistence boundaries

Persist at minimum:

- Drone ownership and stable IDs.
- Drone appearance/identity settings.
- Each drone's source code and script version.
- Relevant farm/building/inventory state.
- Player progression and mission results when those systems exist.

Runtime memory, interpreter objects and active execution stacks are transient unless a later design explicitly introduces checkpointable execution. On returning to the game, the MVP may restore source and require the player to press Run again. Offline execution is not part of the MVP unless separately approved.

---

## 8. Autonomous ecosystem: bees and flowers

### 8.1 Bee design

Bees are autonomous simulation entities, not player-programmable agents. They do not need code workspaces, player-assigned scripts or a general-purpose agent framework.

Their core behavior is intentionally simple:

1. Leave the hive.
2. Search for suitable flowers.
3. Travel to a flower.
4. Pollinate it.
5. Collect nectar.
6. Return to the hive.
7. Contribute to honey production.

The simulation may use internal states such as `searching`, `travelling`, `pollinating`, `returning` and `resting`, but those states are not player-authored code.

### 8.2 Flowers and pollination

Flowers provide a target and resource for bees. Pollination should have a visible, understandable effect on nearby or associated crops, such as improved growth or yield, once the exact rules are balanced.

Avoid opaque random bonuses. Prefer rules players can observe and learn, such as a defined pollination range, eligible crop relationship or pollination state.

### 8.3 Honey

Bees collect nectar and return it to the hive. The hive converts accumulated nectar into honey over time or through a clearly defined production rule.

Honey can become:

- A sellable farm product.
- A market-order requirement.
- A future production-chain ingredient.

For the MVP, a simple flower → bee pollination/nectar → hive → honey → market loop is sufficient.

### 8.4 Scope guardrail

Do not build a complex bee profession hierarchy (worker/explorer/guardian) for the MVP. The bee system's value comes from being a visible autonomous ecosystem that interacts with player-designed farm layouts, not from introducing another programmable-agent taxonomy.

---

## 9. Farming, production and economy

### 9.1 Crop farming

Crop farming remains the first and most important programmable activity. It provides tangible tasks for sequence, variables, conditions, loops, functions, lists, searching and optimization.

Initial crop mechanics should build on the verified Game API and current FarmState where appropriate. Do not describe currently registered entity identifiers as fully playable mechanics; use the Game API and project status documents as the implementation source of truth.

### 9.2 Economy

Gold should have more than one potential source over the longer term:

- Selling harvested crops.
- Selling honey and other ecosystem output.
- Selling processed products.
- Completing programming missions/contracts.
- Fulfilling market orders.

For the MVP, prioritize a small, understandable economy rather than implementing every proposed revenue stream. Economy values, prices, production times, costs and balance are all TBD.

### 9.3 Drone Shop and upgrades

Gold can be spent on:

- Additional drones.
- Drone appearance options where appropriate.
- Drone upgrades (future scope): speed, capacity, battery/endurance or sensor range.

Purchasing another drone increases the number of separately programmable agents available to the player. Upgrades should provide a distinct benefit and should not be confused with buying a new workspace tab.

### 9.4 Buildings and production chains

Future production buildings may transform farm resources into higher-value goods, for example:

- Bakery: grain/flour and other ingredients → baked goods.
- Honey processing: honey → honey products.
- Dairy: milk → dairy products.
- Mill: grain → flour.

These examples illustrate future direction; livestock, aquaculture, full production chains and complex logistics are not required for the MVP.

### 9.5 Market orders

A future market-order system may request specific quantities of products for a reward. Orders create goals that connect farm production with player automation.

Avoid dynamic market complexity until basic resource accounting, inventory and selling are reliable.

---

## 10. Learning design and Fairy

### 10.1 Programming concepts

The intended progression introduces concepts in a practical order:

1. Sequential instructions and basic Game API calls.
2. Variables and values.
3. Conditions.
4. Loops.
5. Functions and parameters.
6. Lists and dictionaries.
7. Search, pathfinding and algorithmic thinking.
8. Multi-drone planning, coordination and optimization.

The exact lesson sequence should be validated through curriculum design and playtesting.

### 10.2 Multi-drone learning opportunities

Multiple drones create problems that a single drone cannot express as naturally:

- Divide work across multiple scripts.
- Avoid two drones targeting the same resource.
- Balance workload.
- Coordinate access to shared storage or production buildings.
- Compare simple and optimized strategies.
- Understand independent state and communication if/when messaging is introduced.

Do not add inter-drone messaging to the MVP solely because multiple drones exist. First validate the core experience of independent scripts operating in the same world.\n\n**Runtime gap:** Normal Run currently gives each Drone a separate continuation/local frame but shares one Python interpreter, heap and module globals. This does not yet satisfy full independent-memory semantics. Step mode uses Worker-per-Drone isolation but has a lower cap and serialization limits. Do not claim that Normal Run Drones have isolated globals until this gap is resolved and tested.

### 10.3 Fairy tutor

Fairy is a product goal, not a currently implemented feature. When implemented, Fairy should:

- Explain programming concepts in the context of the current farm/task.
- Interpret errors and suggest debugging steps.
- Provide graduated hints.
- Encourage the player to reason and edit their own code.
- Avoid silently taking control of drones or completing tasks for the player.

---

## 11. MVP scope

### 11.1 In scope

The MVP should deliver one coherent, verifiable Programming Farm experience:

- Top-down farm presentation with a structured spatial simulation.
- Basic placement/building or farm-layout interaction sufficient to make the farm feel player-owned.
- Crop farming based on a small verified subset of the Game API.
- Drone Shop with direct drone purchase using in-game gold.
- Owned drones with stable IDs and distinct visual identity colors.
- One independent Python script/workspace per owned drone.
- Workspace `+` selector for already-owned drones.
- Run/Stop per drone and a basic Run All/Stop All flow if the multi-script runtime spike supports it safely.
- Bounded Python execution with non-yielding-loop protection and useful diagnostics.
- Autonomous bees, flowers and a simple honey loop.
- Basic inventory and a simple way to earn/spend gold.
- Approximately 10–15 progressive learning missions as the product target; implement the first vertical slice before expanding the curriculum.
- Fairy as a planned tutor capability, subject to the existing MVP sequencing and implementation status.

### 11.2 Explicitly out of scope for the initial MVP

- Separate programmable robot classes for farmer, harvester and transporter roles.
- Player-authored bee scripts or a complex bee profession hierarchy.
- Livestock and poultry simulation.
- Aquaculture/fish farming.
- Large industrial production chains and complex logistics.
- Weather and seasonal simulation.
- Complex pest/disease simulation.
- Offline drone execution and persistent background simulation.
- Competitive multiplayer or player-to-player trading.
- Inter-drone message passing unless required by a validated mission.
- Large-scale drone fleets before performance and runtime isolation are measured.

### 11.3 MVP acceptance criteria

The MVP direction is validated when a player can:

1. Enter a farm and understand the basic crop/programming loop.
2. Purchase a second drone with earned in-game gold.
3. Open the second drone's workspace from the workspace selector.
4. Edit and save each drone's script without overwriting the other.
5. Run two drone programs so both make progress in the same farm session.
6. Stop one drone without unintentionally stopping the other.
7. Trigger a player-code error in one drone without corrupting another drone's saved source or farm state.
8. Interrupt a non-yielding script without freezing the UI indefinitely.
9. Observe bees visit flowers and contribute to honey production without writing bee code.
10. Earn and spend gold through at least one farm activity and drone purchase.
11. Complete a first learning mission with a state-based completion check.
12. Reload the game and find the owned drones and saved source code intact.

These are product acceptance targets, not claims that the current repository already passes them.

---

## 12. Product roadmap

| Phase | Focus | Expected outcome |
|---|---|---|
| 0 — Foundation validation | Stabilize current sandbox, restore automated quality gates, verify the existing Python/Game API loop | Reliable baseline before major redesign |
| 1 — Drone ownership and workspace | Drone ownership model, Drone Shop, stable IDs/colors, one workspace per drone | Player can buy and program multiple drones independently |
| 2 — Multi-script runtime | Technical spike, scheduling, isolation, per-drone budgets, cancellation and recovery | Multiple drone scripts operate safely in one farm |
| 3 — Living farm MVP | Top-down farm experience, crop loop, bees/flowers/honey, basic inventory and gold | Coherent farm gameplay around programming |
| 4 — Learning loop | First complete mission, then expand toward 10–15 missions; Fairy integration when ready | Verifiable educational experience |
| 5 — Expansion | More buildings, production, orders, livestock, aquaculture, seasons and upgrades | Broader farm simulation after MVP validation |

Phases are a proposed ordering. Re-plan based on implementation evidence and technical-spike results.

---

## 13. Technical constraints and dependencies

The repository currently uses React 19, TypeScript 5.9, Vite 7, Babylon.js 8, CodeMirror 6, Pyodide 314.0.8 in a module Web Worker, and a TypeScript Game Core. Keep the Game Core independent from React and Babylon rendering.

Current technical baseline and limitations:

- The farm scene currently uses a 4×4 grid and placeholder entity meshes.
- The current runtime is organized around a single logical drone and sequential action/animation handling.
- Multiple editor windows/files exist, but they are not equivalent to independently executing one script per owned drone.
- Pyodide currently runs in a module Worker and uses a SharedArrayBuffer-backed synchronous-looking RPC bridge; COOP/COEP headers and a secure context are required.
- The current Worker is not a security sandbox.
- Game state is currently client-side; server-authoritative persistence and result validation are not implemented.
- Automated test files, browser E2E and CI quality gates are absent on the current baseline described in the project status report.

Before implementation of multi-drone execution, produce a focused technical design covering worker topology, memory use, cooperative scheduling/yield points, API RPC, deterministic state commits, cancellation, watchdogs and crash recovery. Keep source persistence independent from interpreter lifetime.

---

## 14. Open design decisions

The following decisions remain open and must not be silently treated as finalized:

1. **World presentation:** strict 2D, 2.5D or angled top-down 3D.
2. **Drone movement:** grid/tile movement, continuous movement or a hybrid.
3. **Drone placement:** whether purchased drones appear at a fixed spawn/parking area or are placed by the player.
4. **Drone economy:** starting gold, drone prices, maximum owned drones and upgrade costs.
5. **Drone capabilities:** whether all drones share identical capabilities at first or have model/stat differences.
6. **Workspace persistence:** exact autosave behavior, version history and conflict handling.
7. **Multi-script runtime topology:** one Worker with cooperative contexts versus multiple isolated Workers or another design.
8. **Scheduling semantics:** whether Game API calls are the only yield points, how simulation ticks are ordered and how fairness is guaranteed.
9. **Recovery semantics:** retry limits, checkpoints and how to prevent duplicate non-idempotent actions after a crash.
10. **Offline behavior:** MVP assumes scripts do not continue running while the player is offline.
11. **Bee simulation:** pollination radius, eligible flowers/crops, nectar yield and honey production rate.
12. **Economy:** crop prices, honey price, market orders and resource sinks.
13. **Learning progression:** how lessons, research unlocks and purchases relate to one another.

---

## 15. Source-of-truth and change control

Use this document for product vision, gameplay pillars, player loops and scope. Use the technical documents for implementation contracts and current capability evidence.

When a design decision changes:

1. Update this GDD.
2. Update affected technical documents (Game API, Python Runtime, Layer Architecture, Roadmap or Tech Stack).
3. Record whether the change is implemented, proposed or still open.
4. Verify code and tests before changing an implementation status to complete.

Do not infer that a feature is implemented because it appears in this GDD. For current implementation status, consult [Project Status & Gap Analysis](PROJECT-STATUS-AND-GAP-ANALYSIS.md) and the source code.

## 16. Related documents

- [Project README](../README.md)
- [Project Status & Gap Analysis](PROJECT-STATUS-AND-GAP-ANALYSIS.md)
- [Roadmap](ROADMAP.md)
- [Layer Architecture](LAYER-ARCHITECTURE.md)
- [Python Runtime](PYTHON_RUNTIME.md)
- [Game API](GAME_API.md)
- [Technology Stack](TECH-STACK.md)
