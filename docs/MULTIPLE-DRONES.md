# Multiple Drones

## Player API

The following APIs are unlocked by the Megafarm research node:

- `spawn_drone(function, *args)`: starts a child Drone at the caller's current tile and returns a handle, or `None` when the cap is reached.
- `num_drones()`: current logical fleet count, including the root Drone and running children.
- `max_drones()`: current total Drone limit.
- `has_finished(handle)`: non-blocking completion check.
- `wait_for(handle)`: suspends only the caller until the child completes, then returns the child's Python result.
- `get_drone_position(handle)`: returns a spawned Drone's logical `[x, y]` tile position as a two-element Python list in one query. `get_drone_pos_x(handle)` and `get_drone_pos_y(handle)` are also available.

Example:

```python
def harvest_column(message):
    for _ in range(get_world_size()):
        if can_harvest():
            harvest()
        move(North)
    print(message)
    return get_pos_x()

worker = spawn_drone(harvest_column, "column complete")
if worker is not None:
    result = wait_for(worker)
    print(result)
```

Player code remains ordinary synchronous-looking Python. Do not use `async def` or `await`.

## Runtime model

### Normal Runs

- One Pyodide Worker and one Python interpreter host the root Drone and all child Drone tasks.
- Each Drone has its own logical position/controller, task identity, RunBudget, abort signal and parent/child lifecycle.
- Game API calls are transformed internally into resumable continuations. A task waiting for a Game API result or animation is suspended; other ready tasks can continue.
- Game API requests are dispatched through a FIFO queue. Game Core remains authoritative for validation, action commits, budgets, FarmState, ProgressionState and animations.
- Workspace modules are imported once and cached for the Run. Both `from helpers import work` and `import helpers; helpers.work` are supported when the compiler can resolve the function statically.
- Function objects, nested-function closures, local variables, return values and shared module globals remain inside the same Python interpreter. They are not serialized through JSON between Drones.
- The total fleet cap is eight Drones: the root plus up to seven active children. The root continues to count toward the cap while descendants are running, even if its own function has returned.

### Step mode compatibility path

Step mode still uses the legacy Worker-per-Drone runtime and its blocking SharedArrayBuffer RPC. Its total fleet cap remains three Drones (root plus two children). Imported-function globals and arbitrary shared Python objects do not have the same semantics in this compatibility path.

## Scheduling and shared state

- The scheduler uses a FIFO ready queue and advances one continuation step per Worker event-loop turn.
- A task yields at Game API calls, `spawn_drone`, `wait_for`, and injected checkpoints in `for` and `while` loop bodies.
- Only one Game API operation is dispatched at a time, preserving a stable Game Core commit order. Other ready Python tasks can still run while an API animation is pending.
- `wait_for(handle)` returns the target function's actual Python result. Repeated waits reuse the same result object.
- A child may spawn descendants subject to the same total fleet cap. Parent failure/cancellation cascades to descendants and aborts their in-flight Game Core work.
- FarmState and ProgressionState are shared and authoritative in Game Core. Each Drone has its own position/controller and RunBudget.
- Drones do not collide. There are no tile locks or path reservations: concurrent actions are committed in Game Core order, and custom programs must avoid conflicting writes to the same plot.

## Default showcase scheduling

The default program demonstrates concurrent task branches:

1. Spawn Garden.
2. Spawn Care immediately afterwards. Care starts at the initial plot and waits until Garden is one route position ahead before moving/watering, maintaining a one-plot trailing gap.
3. Spawn Pen and Butcher independently. Butcher waits for each individual pen to reach its final capacity and full population, then processes that pen while Pen may still be filling later pens.
4. Create an 8x8 maze east of the farm and spawn its solver immediately after maze creation.
5. The root waits only at actual dependencies and final completion. Garden/Care, Pen/Butcher and maze solving can progress independently.

Defensive fallbacks run work on the root Drone if a child cannot be spawned. The renderer routes movement, Plant/Build and Butcher effects to the acting Drone's own mesh.

## Supported Python subset and limitations

The cooperative compiler currently supports:

- Ordinary top-level and nested `def` functions with unique names.
- Statically-resolved workspace imports and function calls.
- Shared module globals, function frames and nested closures.
- API calls in normal statements/expressions, including `try`/conditional/control-flow contexts supported by Python generators.
- Cooperative checkpoints in `for` and `while` loop bodies.

The compiler rejects `async def`, `await`, player-written `yield`/`yield from`, class methods that require suspension, imports outside module scope, lambdas/comprehensions containing suspension, API calls in decorators/default expressions, and workspace imports that shadow Game API names. Dynamic function aliases and arbitrary metaprogramming are not inferred.

A single expensive synchronous expression, comprehension/generator expression or native operation can still occupy one Worker turn until it returns. This is cooperative scheduling, not hard preemption. Error line mapping through the transformed/unparsed source is not exact yet.

The Step mode compatibility path retains the older serialized-function restrictions.

## Verification status

The implementation and scheduler tests are committed on `feature/multiple-drones`, but no build, typecheck or tests have been run in this continuation. Manual runtime verification remains outstanding.
