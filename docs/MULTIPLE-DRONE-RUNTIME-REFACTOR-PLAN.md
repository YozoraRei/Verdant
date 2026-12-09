# Multiple-Drone Runtime Refactor Plan

> **Status:** Approved for implementation — in progress (2026-12-09).
>
> This document is the implementation plan for making Verdant's multiple-Drone experience behave more like *The Farmer Was Replaced* (TFWR). Approval starts the migration, but the shared runtime and cooperative scheduler must not be considered complete until their acceptance criteria are demonstrated. The Worker-per-Drone implementation remains the runtime baseline until the resumable-execution prototype is proven.

## 1. Why this work is needed

The current implementation gives every spawned Drone a separate Pyodide interpreter and Worker. This provides strong execution-context isolation, but it creates a mismatch with the desired TFWR-like programming model:

- A function imported from a workspace module (for example, `from helpers import go_to`) belongs to that module's globals, not the root `__main__` namespace.
- The current spawn payload is designed around copying/reconstructing functions and JSON-serializable values. It cannot faithfully preserve arbitrary imported-module globals and shared Python objects.
- Each child loads another Pyodide runtime, increasing startup latency and memory usage.
- Separate interpreters make it difficult to offer ordinary Python function-object semantics and a single shared module environment across the Drone fleet.

The immediate imported-function failure is therefore a symptom of the execution model, not just a missing serialization case.

## 2. Current implementation (baseline — do not change as part of this document)

The current design is:

- One persistent root Pyodide Worker/interpreter.
- One additional Worker/interpreter for each spawned Drone.
- A separate Python namespace and RunBudget for each Drone.
- Drone positions/controllers are independent.
- `FarmState` and `ProgressionState` are shared and authoritative in Game Core.
- Python Game API calls appear synchronous to player code. The worker sends an RPC to the main thread and waits on a `SharedArrayBuffer` response.
- Workspace modules are supplied to the runtime as source strings and imported through the restricted workspace importer.
- `spawn_drone` currently serializes/reconstructs supported function code and JSON-compatible arguments/globals; imported-module function globals are not preserved as a shared Python module environment.

Relevant implementation areas:

- `apps/web/src/game-core/runtime/python-bootstrap.ts`
- `apps/web/src/game-core/runtime/python-runtime-controller.ts`
- `apps/web/src/game-core/runtime/python-runtime-protocol.ts`
- `apps/web/src/workers/python-runtime.worker.ts`
- `apps/web/src/game-core/drone/drone-manager.ts`
- `apps/web/src/game-core/api/game-core.ts`

See also [Multiple Drones](MULTIPLE-DRONES.md) and [Python Runtime](PYTHON_RUNTIME.md).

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

The example is a desired API shape, not a claim that the current runtime supports it.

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

The intended scheduling unit is a Game API call, not an operating-system thread.

1. Start or resume one Drone's Python task.
2. Run pure Python statements until that task reaches a Game API call, yields, returns or raises.
3. Convert the API call into a request carrying the Drone ID and Run ID.
4. Pause that task without blocking the interpreter.
5. Let Game Core validate and commit the request using the matching Drone controller and RunBudget.
6. Play the corresponding animation and deliver the result.
7. Resume the task when its result is available.
8. Give another ready Drone a scheduling turn according to the selected fairness policy.

The Python source written by players should continue to look synchronous. Internally, the runtime may need to transform/compile supported Python functions into resumable task code (for example, AST transformation into generator/coroutine steps). This transformation is a design requirement to investigate, not a selected implementation detail yet.

Do not expose a requirement for players to write `async def`, `await`, generators or scheduler-specific syntax unless a separate product decision explicitly approves it.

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

Target behavior:

- `spawn_drone(function, *args)` accepts a function object from `__main__` or an imported workspace module.
- `import helpers; spawn_drone(helpers.go_to, ...)` and `from helpers import go_to; spawn_drone(go_to, ...)` have equivalent behavior.
- A spawned task uses the same interpreter and module objects as its parent.
- `wait_for(handle)` suspends only the calling Drone task; it must not block the interpreter or prevent the target task from running.
- `has_finished(handle)` remains non-blocking.
- A child may spawn descendants subject to the current Drone cap and progression rules.
- Function arguments, return values and shared objects should follow normal Python semantics where safe, rather than being forced through JSON serialization.

Open semantic questions to resolve before implementation:
- Whether all mutable Python objects are shared by reference, and how to document race/interleaving behavior.
- Whether a task may mutate a shared object between two Game API calls.
- How exceptions propagate through `wait_for`, and whether parent cancellation cascades to descendants.
- Whether function-local state is preserved through every yield point for all supported Python syntax.
- How to treat unsupported constructs such as native extension calls, blocking I/O, threads, generators and dynamic code execution under the restricted runtime.

## 5. Scheduling and determinism

A first version should use a documented cooperative policy, for example round-robin among ready Drone tasks at Game API yield points.

Required guarantees:

- A task that is waiting for an API response or animation does not occupy the interpreter.
- A waiting parent does not prevent its child from running.
- No task can monopolize the interpreter indefinitely with pure Python code. Decide whether to add an instruction/time slice, an interrupt checkpoint, or a documented pure-Python execution limit.
- Game Core commits remain serialized on the main thread.
- Concurrent actions against the same tile remain subject to an explicit conflict policy. Do not imply tile locks or collision avoidance unless implemented.
- Tests must prove that scheduler order is stable for a fixed program and fixed game state, or clearly document any intentionally nondeterministic behavior.

## 6. Migration plan

Implementation was approved on 2026-12-09. Follow these steps in order; do not retire the current Worker-per-Drone path until the resumable-execution prototype and parity checks pass.

1. **Characterize current behavior**
   - Record existing spawn limits, handle lifecycle, budgets, stop behavior, shared farm/progression behavior and API call protocol.
   - Add focused tests around current behavior before changing the runtime.
2. **Prototype resumable Python execution**
   - Prove that two tasks can suspend at API boundaries and resume independently in one Pyodide interpreter.
   - Prove that `wait_for` suspends only the caller.
   - Do not migrate the full game API until this prototype works.
3. **Introduce explicit Drone task context**
   - Route every Game API request with a Drone ID and per-Drone budget/controller.
   - Remove reliance on a single active Python call context.
4. **Implement cooperative scheduler**
   - Add ready, running, waiting-for-api, waiting-for-drone, completed, cancelled and failed task states.
   - Add deterministic scheduling and cancellation/recovery.
5. **Restore natural Python function/module semantics**
   - Pass function objects directly within the shared interpreter.
   - Support imported workspace functions and shared module state.
   - Define and test closure/default/global behavior.
6. **Migrate Game API bindings**
   - Replace synchronous blocking RPC with yield/resume messages while preserving player-facing syntax.
   - Preserve Game Core validation, commit and animation semantics.
7. **Retire per-child Pyodide Workers**
   - Only after parity tests pass, remove the Worker-per-Drone path and associated function serialization code.
8. **Update documentation and examples**
   - Update `MULTIPLE-DRONES.md`, `PYTHON_RUNTIME.md`, API reference and the default examples to reflect verified behavior.

## 6.1 Current Worker-per-Drone showcase implementation

The current default showcase remains on the Worker-per-Drone runtime while the shared-runtime scheduler prototype is pending. Its intended task flow is:

- Garden and Pen workers start independently, with at least one successful Game action between their spawn calls so they do not begin on the same tile.
- The original Drone creates and solves the maze while those two workers execute.
- The maze solver retraces its route and moves to a staging tile outside the maze before launching dependent workers.
- Care starts only after Garden has finished; Butcher starts only after Pen has finished. Care and Butcher can then occupy the two child slots concurrently.
- The root waits for child handles only at these dependency boundaries and at final completion. A wait suspends the calling Worker, not the other Drone Workers.

The current renderer path already exposes `playDroneButcher(droneId, effect, signal)`; `toGameAnimator` routes a child Butcher effect through that method, and the Babylon renderer animates the matching child mesh. This is the required per-Drone animation path; do not add a second Butcher animation mechanism.

This showcase is an orchestration improvement, not implementation of the shared Pyodide interpreter or cooperative scheduler described in Sections 4–7.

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
- Added `get_drone_pos_x(handle)`, `get_drone_pos_y(handle)`, `get_pen_population()` and `get_pen_capacity()` for route coordination and per-pen production logic.
- Reworked the default showcase: Garden starts first; Care joins at the first one-plot trailing position and follows Garden's route; Pen and Butcher workers run independently, with Butcher waiting for each individual pen to reach its own capacity; an 8x8 maze is created east of the farm and its solver is spawned immediately after creation.
- Added scheduler tests for external Drone IDs, serialized API dispatch, fleet-cap handling, child cleanup and wait-cycle detection. Tests were added to the package test script but **were not run**.
- **Remaining limitations:** a single synchronous Python expression or expensive comprehension/generator expression can still occupy one Worker turn until it completes; cooperative preemption occurs at transformed Game API boundaries and loop checkpoints. Error line mapping through the AST-unparsed source is not yet exact. Step mode still uses the legacy runtime.
- No build, typecheck or tests were run. The user will perform manual testing.

### 2026-12-09 — cooperative scheduler host prototype

- Added `apps/web/src/game-core/runtime/cooperative-scheduler.ts`. It models each Drone as a resumable JavaScript Generator task with explicit ready/running/waiting/completed/cancelled/failed states.
- Added yielded `spawn`, `api` and `wait-for` instructions. Spawned tasks receive unique handles and parent IDs; the default cap is eight simultaneous logical tasks, including the root.
- Added a FIFO API request queue. Only one Game API operation is dispatched at a time so authoritative Game Core commits have a stable order, while other ready continuations can run during an outstanding API/animation promise.
- Added per-task AbortSignals, cancellation, error reinjection into suspended generators, wait-cycle detection, and scheduler lifecycle guards.
- **Important limitation:** this is a host-side scheduler prototype consuming JavaScript Generator continuations. It is not connected to Pyodide, the Python worker, Game Core, DroneManager, or the existing blocking SharedArrayBuffer RPC. The eight-task cap is therefore not yet the live gameplay cap.
- The prototype cannot preempt a continuation while it is executing synchronous code. A Python transformation/checkpoint strategy is still required to prevent a player program with a long pure-Python loop from monopolizing the shared interpreter.
- No build, typecheck or tests were run. The user will perform manual testing.

### 2026-12-09 — Python continuation transform prototype

- Added `apps/web/src/game-core/runtime/python-continuation-transform.ts`, which provides an experimental Python AST transformer source string for execution inside Pyodide.
- The transform identifies top-level helper functions that directly call a Game API and propagates generator status through statically-known same-module helper calls. Calls to those functions become `yield from` continuations; direct API calls yield structured `api` requests containing the API name, positional arguments and keyword arguments.
- It generates a module entry point named `_verdant_main`. Top-level assignments are moved into that generator with module globals declared explicitly, while imports and top-level function/class declarations remain at module scope.
- Player code remains ordinary `def` and ordinary API-call syntax. The host must drive each generator and provide the yielded API result.
- The transform rejects `async def`, `await`, starred/expanded API arguments, API calls in lambdas/comprehensions, nested functions/class methods, class bodies, and API calls in decorators/default expressions rather than silently emitting invalid continuations.
- **Known gaps:** imported workspace-module call graphs and attribute calls (for example `helpers.go_to()`) are not inferred automatically; imported generator names must be supplied by a future module-aware compiler pass. Closures, nested/local function continuations, class methods, and full Python control-flow semantics are not yet supported or proven. Pure-Python loops still run until the next transformed suspension point and are not preemptible.
- **Not integrated:** `python-bootstrap.ts`, `python-runtime.worker.ts`, the runtime protocol and controller remain unchanged. Live execution still uses the existing blocking SharedArrayBuffer RPC and Worker-per-Drone model. This prototype does not enable shared-interpreter multi-Drone gameplay or change the live Drone cap.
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
