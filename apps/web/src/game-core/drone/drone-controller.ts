import { assertValidBounds, isInsideFarm, type FarmBounds } from "../farm/farm-bounds.ts";
import { ORIGIN, formatPosition, planReturnPath, stepPosition, type Direction, type Position } from "./drone-state.ts";

export type MoveResult = Readonly<{
  ok: true;
  from: Position;
  to: Position;
  /** True when this move crossed a farm edge and wrapped to the opposite edge. */
  wrapped: boolean;
}>;

/**
 * Authoritative logical drone state. Movement wraps on both axes, matching
 * The Farmer Was Replaced's toroidal farm behavior.
 */
export class DroneController {
  readonly bounds: FarmBounds;
  #position: Position;

  constructor(bounds: FarmBounds, start: Position = ORIGIN) {
    assertValidBounds(bounds);
    if (!isInsideFarm(start[0], start[1], bounds)) {
      throw new RangeError(`Start position ${formatPosition(start)} is outside the farm`);
    }
    this.bounds = bounds;
    this.#position = start;
  }

  get position(): Position {
    return this.#position;
  }

  /** Moves one tile; crossing any edge continues at the opposite edge. */
  tryMove(direction: Direction): MoveResult {
    const from = this.#position;
    const attempted = stepPosition(from, direction);
    const to: Position = [
      (attempted[0] + this.bounds.width) % this.bounds.width,
      (attempted[1] + this.bounds.height) % this.bounds.height,
    ];
    const wrapped = to[0] !== attempted[0] || to[1] !== attempted[1];
    this.#position = to;
    return { ok: true, from, to, wrapped };
  }

  /** Legacy path helper retained for callers that explicitly need a route to origin. */
  planReturn(): Position[] {
    return planReturnPath(this.#position, this.bounds);
  }

  /** Applies one adjacent in-bounds step. */
  stepTo(next: Position): void {
    const distance = Math.abs(next[0] - this.#position[0]) + Math.abs(next[1] - this.#position[1]);
    if (distance !== 1 || !isInsideFarm(next[0], next[1], this.bounds)) {
      throw new RangeError(`Illegal step ${formatPosition(this.#position)} -> ${formatPosition(next)}`);
    }
    this.#position = next;
  }
}
