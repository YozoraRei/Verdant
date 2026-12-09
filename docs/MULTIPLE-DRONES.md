# Multiple Drones

## Player API

The following APIs are unlocked by the Megafarm research node:

- `spawn_drone(function, *args)`: starts a new Drone at the caller's current tile and returns a handle, or `None` when the cap has been reached. A successful spawn costs 200 execution units; a failed spawn costs 1.
- `num_drones()`: number of active Drones, including the original Drone.
- `max_drones()`: current simultaneous Drone limit.
- `has_finished(handle)`: non-blocking completion check; costs 1 execution unit.
- `wait_for(handle)`: waits for completion and returns the spawned function's result. It costs 1 execution unit only when the target has already finished; waiting itself does not consume execution units.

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

Nested functions and captured closure values are transferred with their Python code object. Game API function references (for example, `harvest`) and top-level script function references are copied by name; other arguments, captured values, globals and return values must be JSON-serializable.

## Runtime model

- Each spawned Drone receives its own logical position, Python namespace, Pyodide Worker and execution-unit budget.
- The spawned Drone starts at the caller's current position.
- FarmState and ProgressionState remain shared and authoritative in Game Core.
- Drones do not collide. There are no tile locks: concurrent actions are committed in the order they reach Game Core, so operations on the same tile can race.
- A Drone is removed from the active count when its function terminates. The original Drone is not a permanent master: after its function ends, active children may use the freed capacity to spawn more Drones. A finished child handle remains available to `has_finished` and `wait_for` until the root program and all descendants terminate.
- All Drones are peers: any active Drone may spawn another, and every active Drone counts toward the cap. They share the farm clock and inventory/Power accounting, but each Drone has its own `get_tick_count()` budget.

## Default showcase scheduling

The default showcase uses the three-Drone cap as a small worker fleet:

1. Spawn the Garden worker.
2. The original Drone performs at least one Game action, then spawns the Pen worker at a different tile.
3. The original Drone creates and solves the maze while Garden and Pen work independently.
4. After the maze solver returns to the staging area, wait only for the Garden prerequisite before spawning Care; wait only for the Pen prerequisite before spawning Butcher.
5. Care and Butcher then run concurrently. The original Drone waits for their handles only when collecting final completion.

`has_finished(handle)` is intended for non-blocking status checks while the caller has useful work to perform. Avoid tight polling loops that consume execution units without advancing gameplay. `wait_for(handle)` is appropriate at a real dependency or final completion boundary; it suspends only the calling Drone's Worker while other Workers continue.

The showcase deliberately assigns separate farm regions to Garden, Pen, Care and Butcher. Drones still have no collision or tile reservation system, so custom programs must avoid concurrent writes to the same plots.

## Current Verdant scope

- The current hard cap is three simultaneous Drones total: the original Drone plus two spawned Drones. Megafarm upgrade levels that increase this cap are not implemented yet.
- Child arguments, globals, captured closure values and return values must be JSON-serializable. Non-serializable Python objects and imported-module global environments are not copied.
- Child Drone movement and actions are routed through that Drone's own rendered mesh, including Plant/Build and Butcher animations. Farm state is still committed centrally by Game Core.
- Each child currently loads its own Pyodide runtime in a Worker. This keeps Python execution contexts independent but increases memory and startup cost per spawned Drone.

These are explicit MVP limits, not claims of complete TFWR parity.
