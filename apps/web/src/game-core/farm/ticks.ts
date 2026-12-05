/**
 * Execution-unit model used by the Python/Game API.
 * Successful actions cost 200 units; failed actions and non-free queries cost 1.
 * These units are intentionally independent from the autonomous world clock.
 */
/** Legacy execution-unit conversion ratio; it does not drive autonomous world time. */
export const TICKS_PER_SECOND = 400;

/** Autonomous world simulation cadence, matching Minecraft's default 20 TPS. */
export const WORLD_TICKS_PER_SECOND = 20;
/** Fixed wall-clock duration of one world tick. */
export const WORLD_TICK_MS = 1000 / WORLD_TICKS_PER_SECOND;
/** Cost of a successful move / harvest / plant / till / use_item / swap. */
export const ACTION_TICKS = 200;
/** Cost of a failed action and of every query that is not free. */
export const MINIMAL_TICKS = 1;
/** One unit of Power lasts 30 successful actions = 6000 execution units. */
export const TICKS_PER_POWER = 30 * ACTION_TICKS;

export function secondsToTicks(seconds: number): number {
  return Math.round(seconds * TICKS_PER_SECOND);
}
