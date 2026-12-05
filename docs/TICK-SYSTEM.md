# Verdant Tick System

## Two independent clocks

Verdant separates the simulation clock from Python/Game API accounting.

- **World tick:** autonomous simulation step, fixed at 20 TPS (50 ms per tick).
- **Execution units:** costs charged by Game API calls. Successful actions cost 200; failed actions and non-free queries cost 1; free timing queries cost 0. These values are not elapsed wall-clock time.

`get_tick_count()` continues to report execution units consumed by the current Run. `get_time()` reports world time in seconds.

## Runtime loop

`WorldTickController` receives elapsed time from `requestAnimationFrame` and accumulates it against a 50 ms fixed step. Each completed step calls `FarmState.advance(1)`. Rendering does not advance simulation.

The accumulator allows at most five catch-up ticks per frame. Excess elapsed time is discarded to avoid a spiral of catch-up work after a long stall. When the document is hidden, the accumulator is reset; returning to the tab does not simulate offline time.

The world clock remains active while Python is running or paused in step mode. Stopping a Python Run does not stop world simulation.

## Simulation ownership

Each world tick advances:
- crop growth and pollination growth bonuses;
- water decay;
- passive income timers;
- bee movement, pollen collection, pollination and honey delivery;
- world tick and game-time counters.

Execution-unit charging is separate. It updates `FarmState.executionTick` and consumes Power according to the existing 6,000-unit-per-Power rule. It does not advance crop growth or game time.

## Current scope and next phase

This change establishes the independent fixed-step world loop. It does not yet introduce Minecraft-style scheduled block ticks or random block ticks. Those should be added as separate mechanisms on top of the world tick, without replacing the existing continuous growth, water or bee rules until their gameplay semantics are explicitly migrated and tested.

## Verification notes

The implementation was reviewed against the current Game Core, FarmState and React runtime source. No local typecheck, build, browser run or performance benchmark was available during this change. The 20 TPS cadence, hidden-tab policy and five-tick catch-up cap therefore still need runtime verification.
