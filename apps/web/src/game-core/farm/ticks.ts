/**
 * TFWR timing model ("Timing" / "Execution Details" wiki pages): execution runs at 400 ticks per
 * second before upgrades, an action costs 200 ticks (0.5 s), a failed action or a query costs 1 tick.
 * Plant growth, water and income are measured in game seconds; ticks are converted to seconds
 * through the current execution speed.
 */
export const TICKS_PER_SECOND = 400;
/** Cost of a successful move / harvest / plant / till / use_item / swap. */
export const ACTION_TICKS = 200;
/** Cost of a failed action and of every query that is not free. */
export const MINIMAL_TICKS = 1;
/** One unit of Power lasts 30 actions = 6000 ticks (wiki: Execution Details). */
export const TICKS_PER_POWER = 30 * ACTION_TICKS;

export function secondsToTicks(seconds: number): number {
  return Math.round(seconds * TICKS_PER_SECOND);
}
