import { isInsideFarm, type FarmBounds } from "../farm/farm-bounds.ts";

/** Logical tile position [x, y]. Z (drone height) is not part of the game state yet. */
export type Position = readonly [x: number, y: number];

export const ORIGIN: Position = [0, 0];

export const DIRECTIONS = ["up", "down", "left", "right"] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** up = Y+1, down = Y-1, right = X+1, left = X-1. */
export const DIRECTION_DELTAS: Readonly<Record<Direction, readonly [dx: number, dy: number]>> = {
  up: [0, 1],
  down: [0, -1],
  right: [1, 0],
  left: [-1, 0],
};

export function isDirection(value: string): value is Direction {
  return (DIRECTIONS as readonly string[]).includes(value);
}

export function stepPosition(position: Position, direction: Direction): Position {
  const [dx, dy] = DIRECTION_DELTAS[direction];
  return [position[0] + dx, position[1] + dy];
}

/** One step on the toroidal farm: crossing an edge continues on the opposite edge. */
export function wrappedStep(position: Position, direction: Direction, bounds: FarmBounds): Readonly<{ to: Position; wrapped: boolean }> {
  const attempted = stepPosition(position, direction);
  const to: Position = [
    (attempted[0] + bounds.width) % bounds.width,
    (attempted[1] + bounds.height) % bounds.height,
  ];
  return { to, wrapped: to[0] !== attempted[0] || to[1] !== attempted[1] };
}

export function samePosition(a: Position, b: Position): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

export function formatPosition(position: Position): string {
  return `[${position[0]}, ${position[1]}]`;
}

/**
 * Deterministic Manhattan return path: X is reduced to 0 first, then Y.
 * The start tile is not included; the last element is always [0, 0].
 * Every tile on the path stays inside the farm because the start is inside
 * and both axes only move toward 0.
 */
export function planReturnPath(from: Position, bounds: FarmBounds): Position[] {
  if (!isInsideFarm(from[0], from[1], bounds)) {
    throw new RangeError(`Cannot plan a return path from outside the farm: ${formatPosition(from)}`);
  }
  const path: Position[] = [];
  let [x, y] = from;
  while (x > 0) { x -= 1; path.push([x, y]); }
  while (y > 0) { y -= 1; path.push([x, y]); }
  return path;
}
