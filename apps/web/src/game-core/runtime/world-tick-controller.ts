import { WORLD_TICK_MS } from "../farm/ticks.ts";

/**
 * Converts render-frame elapsed time into deterministic fixed world ticks.
 * Large frame gaps are bounded to avoid an unbounded catch-up spiral after stalls.
 */
export class WorldTickController {
  readonly #onTick: () => void;
  readonly #maxCatchUpTicks: number;
  #accumulatorMs = 0;

  constructor(onTick: () => void, maxCatchUpTicks = 5) {
    if (!Number.isInteger(maxCatchUpTicks) || maxCatchUpTicks < 1) {
      throw new RangeError("maxCatchUpTicks must be a positive integer.");
    }
    this.#onTick = onTick;
    this.#maxCatchUpTicks = maxCatchUpTicks;
  }

  /** Fractional progress toward the next fixed simulation tick, for render interpolation. */
  get interpolationAlpha(): number { return Math.max(0, Math.min(1, this.#accumulatorMs / WORLD_TICK_MS)); }

  /** Feed elapsed wall-clock time from requestAnimationFrame; returns ticks processed. */
  advanceFrame(elapsedMs: number): number {
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
      throw new RangeError(`Invalid frame duration: ${elapsedMs}.`);
    }
    const boundedElapsed = Math.min(elapsedMs, WORLD_TICK_MS * this.#maxCatchUpTicks);
    this.#accumulatorMs += boundedElapsed;
    let processed = 0;
    while (this.#accumulatorMs + 1e-9 >= WORLD_TICK_MS && processed < this.#maxCatchUpTicks) {
      this.#accumulatorMs -= WORLD_TICK_MS;
      this.#onTick();
      processed += 1;
    }
    return processed;
  }

  /** Drop fractional accumulated time when the app is backgrounded or the clock is paused. */
  reset(): void {
    this.#accumulatorMs = 0;
  }
}
