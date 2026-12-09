# Multiple-Drone Runtime Refactor Plan

> **Status:** Approved for implementation — in progress (2026-12-09).
>
> This document tracks the shared-interpreter migration for Verdant's multiple-Drone experience. Normal Runs now use the shared Pyodide cooperative path; Step mode retains the Worker-per-Drone compatibility path. The implementation is committed but remains unverified until the acceptance criteria and manual checks are completed.

## 1. Why this work is needed

The current implementation gives every spawned Drone a separate Pyodide interpreter and Worker. This provides strong execution-context isolation, but it creates a mismatch with the desired TFWR-like programming model:

- A function imported from a workspace module (for example, `from helpers import go_to`) belongs to that module's globals, not the root `__main__` namespace.
- The current spawn payload is designed around copying/reconstructing functions and JSON-serializable values. It cannot faithfully preserve arbitrary imported-module globals and shared Python objects.
- Each child loads another Pyodide runtime, increasing startup latency and memory usage.
- Separate interpreters make it difficult to offer ordinary Python function-object semantics and a single shared module environment across the Drone fleet.

The immediate imported-function failure is therefore a symptom of the execution model, not just a missing serialization case.

## 2. Current runtime paths

Normal Runs use one persistent Pyodide Worker and one Python interpreter for the root Drone and all child Drone tasks. The shared path includes:

- One shared Python namespace and workspace module cache.
- A cooperative scheduler with per-Drone task records, controllers, positions, RunBudgets, parent/child relationships and lifecycle states.
- Asynchronous Game API requests carrying explicit Run and Drone IDs. Game Core remains authoritative for validation, commits, budgets, FarmState, ProgressionState and animations.
- A FIFO Game API dispatch queue. A task waiting for an API result or animation is suspended while other ready continuations receive turns.
- A Python AST compiler that transforms supported player-facing synchronous-looking Python into generator continuations. Players do not write `async def` or `await`.
- Workspace modules are imported through the restricted importer and cached once per Run. Imported function objects and shared module globals remain inside the same interpreter.

Step mode remains on the legacy Worker-per-Drone implementation because its blocking step-control protocol has not yet been migrated. The legacy path continues to use synchronous-looking API wrappers and SharedArrayBuffer RPC.

The logical fleet cap is eight total Drones (root plus seven children) for normal cooperative Runs and three total Drones for Step mode. The root counts toward the cap even after its own task has completed while descendants are still running.

Relevant implementation areas:

- `apps/web/src/game-core/runtime/cooperative-scheduler.ts`
- `apps/web/src/game-core/runtime/python-continuation-transform.ts`
- `apps/web/src/game-core/runtime/python-continuation-bridge.ts`
- `apps/web/src/game-core/runtime/python-bootstrap.ts`
- `apps/web/src/game-core/runtime/python-runtime-controller.ts`
- `apps/web/src/game-core/runtime/python-runtime-protocol.ts`
- `apps/web/src/workers/python-runtime.worker.ts`
- `apps/web/src/game-core/drone/drone-manager.ts`
- `apps/web/src/game-core/api/game-core.ts`

The shared path is integrated but not yet build-, typecheck- or test-verified. See also [Multiple Drones](MULTIPLE-DRONES.md) and [Python Runtime](PYTHON_RUNTIME.md).

## 3. Alternatives considered

### A. Module-aware function references (smallest change)

Represent a top-level workspace function as a reference such as `{ module: "helpers", qualname: "go_to" }`. The child runtime imports that module and resolves the function.

**Advantages**
- Lowest implementation cost.
- Supports common forms such as `from helpers import go_to` and `helpers.go_to`.
- Keeps the current Worker-per-Drone isolation.

**Limitations**
- Does not share one interpreter, module cache, mutable globals or arbitrary Python objects.
- Requires explicit rules for nested functions, closures, defaults and module dependencies.
- Every child still needs its own Pyodide runtime.

This is a useful compatibility fix, but it is not the preferred long-term architecture if TFWR-like shared Python semantics are the goal.

### B. Copy module source and reconstruct functions (medium change)

Send required workspace module sources to the child, import them there, and resolve the target function.

**Advantages**
- More robust than serializing an imported function's code object alone.
- Preserves the imported module's globals inside that child's interpreter.
- Can reuse much of the current worker architecture.

**Limitations**
- The child still has a separate interpreter and a separate copy of module state.
- Changes to mutable module globals are not shared between Drones.
- More copying and initialization work; not equivalent to a shared Python runtime.

### C. Shared Python runtime with cooperative Drone scheduler (recommended target)

Use one Pyodide interpreter and one workspace module environment for the whole Drone fleet. Each Drone is a separately scheduled execution task with its own logical Drone state.

Target player-facing code remains ordinary synchronous-looking Python:

```python
from helpers import go_to

def work():
    go_to(5, 10)

child = spawn_drone(work)
wait_for(child)
```

This player-facing shape is supported by normal cooperative Runs; Step mode remains on the legacy compatibility path.

**Advantages**
- Function objects can be passed directly without serializing/reconstructing their code.
- Imported functions resolve naturally in the shared module cache.
- Mutable module globals and shared Python objects have consistent interpreter-level identity.
- Pyodide is initialized once rather than once per Drone.
- A scheduler can make Drone execution order explicit and deterministic at Game API boundaries.

**Major engineering constraint**

The current Python bindings block synchronously while waiting for Game Core to answer an RPC through `SharedArrayBuffer`. A single interpreter cannot run another Drone task while the currently executing Python stack is blocked in that synchronous wait. Merely moving all Drones into one Worker or sharing one Pyodide instance will therefore deadlock or serialize execution incorrectly.

The refactor must replace the blocking-per-call execution path with a cooperative, resumable execution model.

## 4. Recommended target architecture

### 4.1 Runtime ownership

- One long-lived Pyodide Worker owns the interpreter and workspace module cache.
- The main thread remains authoritative for Game Core, FarmState, ProgressionState, rendering and animations.
- A Drone scheduler owns task lifecycle and decides which Drone may execute next.
- Each Drone has a task record containing its handle, logical position/controller, status, parent/children, RunBudget and pending Game API operation.
- Python globals and imported modules belong to the shared interpreter. Drone-local execution state (task stack/continuation, current Drone identity and API context) belongs to the scheduler.

### 4.2 Cooperative scheduling at Game API boundaries

The production cooperative path schedules at Game API boundaries and injected loop checkpoints:

1. Start or resume one Drone's Python generator continuation.
2. Run pure Python until the task reaches a Game API call, spawn/wait operation, loop checkpoint, return or exception.
3. Convert the operation into a request carrying the Run ID and Drone ID.
4. Suspend that task without blocking the Pyodide interpreter.
5. Let Game Core validate and commit the request using the matching Drone controller and RunBudget.
6. Play the corresponding animation and deliver the result.
7. Resume the task when its result is available.
8. Give another ready Drone a scheduling turn. The ready queue is FIFO; each continuation turn yields back to the Worker event loop.

Player source remains ordinary synchronous-looking Python. The compiler rewrites supported calls and inserts checkpoints into `for` and `while` loop bodies. It rejects unsupported suspension contexts rather than silently generating invalid Python.

**Preemption boundary:** a single synchronous expression, expensive comprehension/generator expression or native operation can still occupy a Worker turn until it returns. Loop checkpoints and API boundaries provide cooperative fairness; they are not hard real-time preemption.

### 4.3 Game API and animation protocol

- Every API request must carry an explicit Drone ID; never infer the acting Drone from a single global "current Drone" while tasks can be interleaved.
- Preserve the existing Game Core validation order, atomic state commits, unlock checks, action/query budgets and API return values.
- A task must yield while an action animation is pending; it must not block the shared interpreter.
- Stop must cancel all active tasks and pending API/animation requests for the Run, wake every suspended task and leave already committed game state intact.
- A worker crash or scheduler failure must not leave a Drone marked running forever.
- Keep the root Drone and child Drone lifecycle semantics consistent with the current public API unless a separate product decision changes them.

### 4.3.1 Smooth Drone movement animation for `move()`

The runtime refactor must also address the visual quality of Drone movement. The current `move()` animation can appear jerky or step-like; the target is continuous, smooth movement between adjacent tile positions.

Requirements for the future implementation:

- Treat the committed Game Core position as the authoritative destination, while the renderer animates the Drone's visual transform from its previous world position to the new one.
- Use elapsed-time-based interpolation (delta time), not a fixed visual displacement per rendered frame, so movement speed remains consistent across different frame rates.
- Use elapsed-time-based linear interpolation at a constant speed for each movement segment. Do not ease independently at every tile boundary, because repeatedly accelerating and decelerating makes a straight traversal look jerky.
- Keep a clearly defined duration and endpoint. Avoid visible snapping at the beginning or end of a move.
- Keep logical position, animation start/end positions and animation progress distinct. Do not update the visual transform by repeatedly rounding intermediate coordinates to tile positions.
- A Drone's next movement command must not visually overtake or reset an unfinished movement animation. Define whether the task waits for its own movement animation to finish before its next action is presented, and keep that behavior consistent.
- Multiple Drones must animate independently. One Drone starting, finishing, pausing or waiting must not reset another Drone's animation state.
- Handle stop, cancellation, runtime errors, scene pause/resume and renderer reattachment without leaving a Drone between tiles or snapping it to a stale destination. On completion/cancellation, reconcile the visual transform with the authoritative logical position.
- Keep movement animation presentation separate from Game Core validation and state commits: smoothing must not change movement legality, action costs, tick advancement, or the authoritative tile reached.

Implementation investigation should inspect the current movement command/animation lifecycle in the Drone controller, renderer and scene animation loop before selecting the interpolation mechanism. Do not assume the current jerkiness has a single cause; verify whether it comes from command cadence, animation queueing, frame timing, transform updates or synchronization between runtime and renderer.

### 4.3.2 Plant/build action and entity-growth animation

- On a successful `plant()` or `build()`, the acting Drone should descend close to the ground, briefly make contact, then rise back to its previous flight height. Keep the complete action animation within the pre-existing 200ms action pacing so adding visuals does not slow program execution.
- The action animation belongs to the acting Drone, including child Drones, and must be cancelled/reconciled when that Drone stops, is removed or the renderer is disposed.
- Butcher must animate the mesh belonging to the Drone that invoked it; child Drone Butcher effects must never be routed through the root Drone mesh.
- The default showcase should stagger worker launches by at least one Game action and overlap independent work. Use `wait_for` only at real dependency boundaries (for example, Butcher waits for its Pen builder), not as a blanket barrier after every spawn.
- The target fleet capacity is eight total Drones: the root plus up to seven child tasks. This cap applies to logical scheduled tasks in the shared interpreter, not to a pool of seven additional Pyodide Workers.
- Newly created plant models should begin at a near-zero scale and grow continuously according to their growth progress.
- Do not recreate an otherwise identical plant model merely because its maturity or pollination state changed; update its scale from the current growth progress instead.
- Animals should likewise grow from a near-zero scale as their growth progress advances. Keep model identity and visual growth progress separate.

### Movement-animation acceptance checks

- [ ] A single Drone moving across a sequence of adjacent tiles follows a constant-speed linear path without per-tile easing or visible snapping.
- [ ] The Drone reaches the exact rendered destination corresponding to its committed Game Core tile.
- [ ] Consecutive `move()` calls do not cause skipped, shortened, restarted or overlapping visual transitions.
- [ ] Two or more Drones can move concurrently with independent animation progress and consistent apparent speed.
- [ ] Waiting, pausing, resuming and stopping during movement do not leave visual and logical positions out of sync.
- [ ] Movement animation changes do not alter Game API results, action budgets, tick advancement or tile occupancy.
- [ ] Successful `plant()` and `build()` calls animate the acting Drone down to the plot and back up; failed calls do not play the action animation.
- [ ] A successful child `butcher()` animates the child Drone mesh and carries the animal with that same Drone; the root Drone mesh remains unaffected.
- [ ] Plant models appear from near-zero scale and track growth progress without being recreated at maturity; animal models grow from near-zero scale too.
- [ ] Cancelling an action animation restores the Drone to its starting flight height and leaves no active render observer behind.

### 4.4 Spawn, wait and function semantics

The cooperative path currently supports:

- `spawn_drone(function, *args)` with named Python function objects from `__main__` or imported workspace modules.
- Both `import helpers; spawn_drone(helpers.work)` and `from helpers import work; spawn_drone(work)`.
- Nested functions with unique names, including closures, because the function object and its closure remain in the shared interpreter.
- Shared mutable globals within the same module and a single cached module object shared by all Drone tasks.
- Arbitrary Python child arguments and return values within the same interpreter; task results are retained by Python-side handles rather than JSON-serialized.
- `wait_for(handle)` suspends only the caller and returns the child's Python result. Repeated waits reuse the same result.
- `has_finished(handle)` remains non-blocking.
- Nested spawning subject to the eight-total-Drone cap. Parent failure/cancellation cascades to descendants.

The compiler currently rejects `async def`, `await`, player-written `yield`/`yield from`, class methods that require suspension, workspace imports outside module scope, lambdas/comprehensions containing suspension, API calls in decorators/default expressions, and calls that cannot be resolved statically. Dynamic function aliases and arbitrary metaprogramming are not inferred.

The Step-mode compatibility path still uses the legacy serialized-function spawn implementation and does not provide the shared-interpreter semantics above.

## 5. Scheduling and determinism

The shared scheduler uses a FIFO ready queue. Each continuation executes one generator step at a time and yields to the Worker event loop. API and spawn requests are serialized through a FIFO queue so Game Core commits retain a stable order.

Current guarantees:

- A task waiting for an API response or animation does not occupy the interpreter.
- A waiting parent does not prevent its child from running.
- `for` and `while` loops receive checkpoints so pure loop bodies yield between iterations.
- Game Core commits remain serialized on the main thread.
- Every API request carries an explicit Drone ID and uses that Drone's controller and RunBudget.
- Stop, task failure and parent cancellation abort in-flight API work and close descendant continuations.
- Same-tile conflicts remain governed by Game Core's existing validation; no tile reservation or collision-avoidance system is implied.

The scheduler tests cover external Drone IDs, serialized API dispatch, interleaving, fleet-cap handling, spawn cleanup, cancellation during an in-flight spawn and wait-cycle detection. They have been added but not run.

## 6. Migration status

Implementation was approved on 2026-12-09. Current status:

1. **Characterize current behavior** — documented; full parity tests remain outstanding.
2. **Prototype resumable Python execution** — implemented with the AST compiler, Python generator bridge and scheduler; not yet runtime-verified.
3. **Introduce explicit Drone task context** — implemented for normal Runs with per-Drone controller, ID, RunBudget and abort signal.
4. **Implement cooperative scheduler** — integrated for normal Runs with ready/running/waiting/completed/cancelled/failed states, FIFO API dispatch, spawn, wait and cancellation.
5. **Restore Python function/module semantics** — supported subset implemented for imported workspace functions, shared module objects, nested functions and closures; dynamic aliasing and class methods requiring suspension remain unsupported.
6. **Migrate Game API bindings** — normal Runs use asynchronous yield/resume messages while preserving synchronous-looking player code; Step mode remains on blocking RPC.
7. **Retire per-child Pyodide Workers** — completed for normal Runs only. The legacy Step-mode path still creates child Workers.
8. **Update documentation and examples** — runtime plan and Game API docs updated; remaining product docs and manual parity verification are outstanding.

Do not claim the migration is fully verified until the user runs the project checks and exercises the manual acceptance criteria.

## 6.1 Current cooperative showcase implementation

The default showcase now runs on the shared-interpreter cooperative path:

- Garden is spawned first. Care is spawned immediately after it, starts at the root's initial plot and waits until Garden is one route position ahead before moving/watering. Care follows the same route with a one-plot trailing gap rather than waiting for Garden to finish.
- Pen and Butcher workers are spawned independently. Butcher visits each pen and waits until that pen reaches its final capacity and its population equals that capacity; it can process a completed pen while Pen continues filling later pens.
- The root creates an 8x8 maze east of the farm at the configured eastern origin and spawns the maze solver immediately after creation. Maze solving proceeds independently of Garden/Care/Pen/Butcher tasks.
- The root waits only at actual dependencies and final completion. Defensive fallbacks remain for failed or capacity-limited spawns.
- The existing renderer path exposes `playDroneButcher(droneId, effect, signal)`; `toGameAnimator` routes a child Butcher effect to the matching child mesh. No second Butcher animation mechanism is introduced.

## 7. Acceptance criteria

The refactor is not complete until all of the following are demonstrated:

- [ ] One Pyodide interpreter is used for the root Drone and all child Drones in a Run.
- [ ] Both imported-function forms work: `from helpers import work` and `import helpers; helpers.work`.
- [ ] The spawned function sees the same imported module object and shared module globals as the parent.
- [ ] Two or more Drones can make progress while another Drone is waiting for an API response or animation.
- [ ] `wait_for` blocks only its caller task and returns the target function's result.
- [ ] Nested spawning, Drone caps, handle lifecycle and descendant shutdown behave as documented.
- [ ] Per-Drone positions, controllers, budgets and output attribution remain correct.
- [ ] FarmState and ProgressionState remain authoritative and shared.
- [ ] Stop, error, timeout, worker disposal and reload leave no orphaned tasks or pending requests.
- [ ] Game API validation, action costs, query costs, tick advancement and animation behavior remain correct.
- [ ] The scheduler has deterministic, documented ordering and a tested policy for same-tile conflicts.
- [ ] Memory use and startup time improve versus one Pyodide interpreter per child Drone.
- [ ] No player-facing example requires `async`/`await` or scheduler-specific syntax.

## 8. Non-goals for the first refactor

Unless separately approved, do not bundle these into the runtime migration:

- Increasing the simultaneous Drone cap beyond the newly approved target of eight total Drones.
- Adding tile reservations, pathfinding or collision avoidance.
- Changing the farm economy, progression unlocks or action costs.
- Adding arbitrary third-party Python packages or unrestricted imports.
- Redesigning Drone appearance or introducing unrelated animation systems. The separately approved scope includes linear movement, plant/build dive animations and continuous entity growth scaling.
- Rewriting unrelated farm, editor or rendering systems.

## 9. Implementation progress

### 2026-12-09 — shared Pyodide cooperative runtime integrated

- Connected `CooperativeDroneScheduler` to the production Python Worker for normal Runs. One Pyodide interpreter now hosts the root and spawned Python continuations; child Drones no longer need a separate Pyodide Worker in this path.
- Added asynchronous `cooperative-call` and `cooperative-spawn` messages. The main thread remains authoritative for Game Core validation, RunBudget accounting, FarmState, DroneController instances, action commits and animation. The scheduler serializes Game API dispatch in FIFO order while other ready tasks continue during an outstanding animation.
- The Python AST compiler rewrites ordinary Game API calls, `spawn_drone` and `wait_for` into internal continuation instructions. Loop bodies receive cooperative checkpoints, and scheduler turns yield to the Worker event loop so Stop and other Drones can progress.
- Workspace imports are compiled as a graph. Both `from helpers import work` and `import helpers; helpers.work` are supported for statically-resolved functions. Each imported module is cached once in the shared interpreter; its module globals, function objects and nested-function closures remain Python objects in that interpreter.
- Local variables and function frames survive API suspension because the Python generator frame remains in Pyodide. Nested functions with unique names can be transformed; class methods that require suspension, module imports outside module scope, lambdas/comprehensions containing suspension, API calls in decorators/defaults, player-written `yield`, `async def` and `await` are rejected.
- Added per-task result handles so `wait_for` returns arbitrary Python values without serializing them across the Worker boundary. Repeated waits reuse the same result object. Parent failure/cancellation shuts down descendants and aborts their in-flight Game Core work.
- Normal Runs raise the logical fleet cap to eight total Drones (root plus seven children). Step mode intentionally retains the legacy Worker-per-Drone path and its three-Drone cap while the step-control protocol is migrated.
- Added `get_drone_pos_x(handle)`, `get_drone_pos_y(handle)`, `get_drone_position(handle)`, `get_pen_population()` and `get_pen_capacity()` for route coordination and per-pen production logic.
- Reworked the default showcase: Garden starts first; Care joins at the first one-plot trailing position and follows Garden's route; Pen and Butcher workers run independently, with Butcher waiting for each individual pen to reach its own capacity; an 8x8 maze is created east of the farm and its solver is spawned immediately after creation.
- Added scheduler tests for external Drone IDs, serialized API dispatch, fleet-cap handling, child cleanup and wait-cycle detection. Tests were added to the package test script but **were not run**.
- **Remaining limitations:** a single synchronous Python expression or expensive comprehension/generator expression can still occupy one Worker turn until it completes; cooperative preemption occurs at transformed Game API boundaries and loop checkpoints. Error line mapping through the AST-unparsed source is not yet exact. Step mode still uses the legacy runtime.
- No build, typecheck or tests were run. The user will perform manual testing.

### 2026-12-09 — initial showcase and rendering implementation

- Initial showcase version used eleven 4x4 crop gardens, five 4x4 animal pens and a smaller maze. Its orchestration was subsequently replaced by the cooperative showcase described above.
- Replaced per-tile smoothstep movement with constant-speed linear interpolation; retained delta-time-based updates, long-frame clamping and independent per-Drone movement queues.
- Added successful plant/build action effects: the acting Drone dives toward the plot, briefly holds, then returns to its previous flight height. Action animations are cancelled on abort, Drone removal, snap and renderer disposal.
- Changed crop and animal visuals to scale from near zero according to growth progress. Crop models are no longer rebuilt solely because maturity or pollination state changes.
- Increased the visible movement duration to 180 ms while keeping Game Core's committed tile and action semantics authoritative.
- The shared Pyodide cooperative runtime is now integrated for normal Runs; Step mode remains on the legacy Worker-per-Drone compatibility path.
- No build, typecheck or tests were run as part of this implementation slice.

## 10. Decision record

- **Current decision:** implementation approved on 2026-12-09. The shared-interpreter cooperative path is integrated for normal Runs; Step mode remains on the legacy Worker-per-Drone path.
- **Runtime target:** one shared Pyodide interpreter with cooperative scheduling at Game API boundaries.
- **Fleet cap:** eight total Drones (root plus seven child tasks) for normal cooperative Runs; Step mode remains capped at three.
- **Compatibility requirement:** keep player code synchronous-looking and preserve the current public Drone API.
- **Verification status:** implementation is committed, but no build, typecheck or tests have been run in this continuation. Manual verification remains outstanding.
- **Approval:** granted by the user on 2026-12-09.
