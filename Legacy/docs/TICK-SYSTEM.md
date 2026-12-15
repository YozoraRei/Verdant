# Verdant Tick System

## Two independent counters

Verdant separates autonomous simulation time from Python/Game API execution accounting.

- **World tick:** one deterministic simulation step, fixed at 20 TPS (50 ms per tick).
- **Execution units:** costs charged by Game API calls. Successful actions cost 200; failed actions and non-free queries cost 1; free timing queries cost 0. These units do not advance the world simulation.

`get_tick_count()` reports execution units consumed by the current Run. `get_time()` reports world time in seconds derived from the world tick count (`worldTicks / 20`).

## Runtime clock

`WorldTickController` receives elapsed wall-clock milliseconds from `requestAnimationFrame` and accumulates them against a 50 ms fixed step. Each completed step calls `FarmState.advanceRealtimeTick()`; the method advances exactly one world tick and throttles immutable UI snapshots to five updates per second.

The wall clock is only a scheduler for the main simulation loop. Gameplay timers do not store or decrement seconds.

The accumulator allows at most five catch-up ticks per frame. Excess elapsed time is discarded to avoid a spiral of catch-up work after a long stall. When the document is hidden, the accumulator is reset; returning to the tab does not simulate offline time.

The world clock remains active while Python is running or paused in step mode. Stopping a Python Run does not stop world simulation.

## Tick-based simulation

All autonomous gameplay durations are represented in world ticks:

- crop growth, fertilizer acceleration and pollination growth bonuses;
- water decay and shelter-puddle refill;
- passive Water/Fertilizer income intervals;
- bee collection, movement and pollination;
- animal feeding duration, growth, production intervals, thirst, roaming waits and movement;
- breeding eligibility ramp and reproduction cooldown.

Durations retain their existing game-time equivalents at 20 TPS. Movement velocities and accelerations are expressed per tick. `get_time()` and user-facing labels may still display seconds by converting the tick count; these are presentation/API values, not simulation clocks.

## Execution-unit accounting

Execution-unit charging is separate. It updates `FarmState.executionTick` and consumes Power according to the existing 6,000-unit-per-Power rule. It does not advance crops, animals, bees, water, passive income or game time.

## Scope

The fixed-step world loop remains the only autonomous simulation scheduler. No gameplay subsystem creates its own wall-clock timer. The renderer may still use frame timing for interpolation and visual effects, but it cannot advance simulation state.

## Verification notes

Source changes were reviewed against Game Core, FarmState, world expansion and the React runtime. Automated typecheck, tests, lint, production build and browser verification have not yet been run for this migration.
