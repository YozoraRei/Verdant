import { assertValidBounds, isInsideFarm, type FarmBounds } from "../farm/farm-bounds.ts";
import { ORIGIN, formatPosition, planReturnPath, stepPosition, type Direction, type Position } from "./drone-state.ts";

export type MoveResult =
  | Readonly<{ ok: true; from: Position; to: Position }>
  | Readonly<{ ok: false; reason: "out-of-bounds"; from: Position; attempted: Position }>;

/**
 * Authoritative logical drone state. No rendering, no timing: it only decides
 * whether a move is legal and records the new position.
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

  /** Validates the destination first; an invalid move leaves the position untouched. */
  tryMove(direction: Direction): MoveResult {
    const from = this.#position;
    const attempted = stepPosition(from, direction);
    if (!isInsideFarm(attempted[0], attempted[1], this.bounds)) {
      return { ok: false, reason: "out-of-bounds", from, attempted };
    }
    this.#position = attempted;
    return { ok: true, from, to: attempted };
  }

  /** Manhattan path from the current position back to [0, 0] (start excluded). */
  planReturn(): Position[] {
    return planReturnPath(this.#position, this.bounds);
  }

  /** Applies one step of a planned path. Only adjacent in-bounds tiles are accepted. */
  stepTo(next: Position): void {
    const distance = Math.abs(next[0] - this.#position[0]) + Math.abs(next[1] - this.#position[1]);
    if (distance !== 1 || !isInsideFarm(next[0], next[1], this.bounds)) {
      throw new RangeError(`Illegal step ${formatPosition(this.#position)} -> ${formatPosition(next)}`);
    }
    this.#position = next;
  }
}
