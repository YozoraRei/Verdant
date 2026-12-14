import type { FarmBounds } from "./farm-bounds.ts";
import type { Direction, Position } from "../drone/drone-state.ts";
import type { ItemId } from "./items.ts";

type Cell = { x: number; y: number; walls: Record<Direction, boolean> };
type Maze = { origin: Position; size: number; cells: Cell[]; treasure: Position; relocations: number };

const DIRECTIONS: readonly Direction[] = ["up", "right", "down", "left"];
const DELTAS: Readonly<Record<Direction, readonly [number, number]>> = {
  up: [0, 1], right: [1, 0], down: [0, -1], left: [-1, 0],
};
const OPPOSITE: Readonly<Record<Direction, Direction>> = {
  up: "down", right: "left", down: "up", left: "right",
};

export type MazeWorldSnapshot = Readonly<{
  maze: Readonly<{
    origin: Position;
    size: number;
    treasure: Position;
    cells: readonly Readonly<{ position: Position; open: readonly Direction[] }>[];
  }> | null;
}>;

/** Maze-only world mechanics. Livestock/building simulation is deliberately not part of the active game core. */
export class MazeWorld {
  readonly #bounds: FarmBounds;
  readonly #items: Record<ItemId, number>;
  readonly #random: () => number;
  #maze: Maze | null = null;

  constructor(bounds: FarmBounds, items: Record<ItemId, number>, random: () => number) {
    this.#bounds = bounds;
    this.#items = items;
    this.#random = random;
  }

  clear(): void {
    this.#maze = null;
  }

  canMove(position: Position, direction: Direction): boolean {
    const maze = this.#maze;
    if (!maze || !this.#contains(maze, position)) return true;
    const cell = maze.cells[(position[1] - maze.origin[1]) * maze.size + position[0] - maze.origin[0]];
    const [dx, dy] = DELTAS[direction];
    return !!cell && !cell.walls[direction] && this.#contains(maze, [position[0] + dx, position[1] + dy]);
  }

  createMazeAt(position: Position, size: number, onBush: boolean): boolean {
    if (!onBush || this.#maze || !Number.isInteger(size) || size < 1 || this.#items["weird-substance"] < size ||
      position[0] + size > this.#bounds.width || position[1] + size > this.#bounds.height) return false;

    const cells: Cell[] = Array.from({ length: size * size }, (_, index) => ({
      x: index % size,
      y: Math.floor(index / size),
      walls: { up: true, right: true, down: true, left: true },
    }));
    const seen = new Set([0]);
    const stack = [0];
    while (stack.length) {
      const index = stack[stack.length - 1];
      const x = index % size;
      const y = Math.floor(index / size);
      const choices = DIRECTIONS
        .map(direction => ({ direction, x: x + DELTAS[direction][0], y: y + DELTAS[direction][1] }))
        .filter(next => next.x >= 0 && next.y >= 0 && next.x < size && next.y < size && !seen.has(next.y * size + next.x));
      if (!choices.length) {
        stack.pop();
        continue;
      }
      const next = choices[Math.min(choices.length - 1, Math.floor(this.#random() * choices.length))];
      const nextIndex = next.y * size + next.x;
      cells[index].walls[next.direction] = false;
      cells[nextIndex].walls[OPPOSITE[next.direction]] = false;
      seen.add(nextIndex);
      stack.push(nextIndex);
    }

    const far = Math.min(size * size - 1, Math.floor(this.#random() * size * size));
    this.#items["weird-substance"] -= size;
    this.#maze = {
      origin: position,
      size,
      cells,
      treasure: [position[0] + far % size, position[1] + Math.floor(far / size)],
      relocations: 0,
    };
    return true;
  }

  mazeEntityAt(position: Position): "treasure" | "hedge" | null {
    if (!this.#maze || !this.#contains(this.#maze, position)) return null;
    return this.#maze.treasure[0] === position[0] && this.#maze.treasure[1] === position[1] ? "treasure" : "hedge";
  }

  measureTreasureAt(position: Position): Position | null {
    return this.#maze && this.#contains(this.#maze, position) ? this.#maze.treasure : null;
  }

  harvestTreasureAt(position: Position): number | null {
    if (this.mazeEntityAt(position) !== "treasure") return null;
    const gold = this.#maze!.size * this.#maze!.size;
    this.#items.gold += gold;
    this.#maze = null;
    return gold;
  }

  harvestWrongMazeTileAt(position: Position): boolean {
    if (this.mazeEntityAt(position) !== "hedge") return false;
    this.#maze = null;
    return true;
  }

  reuseMazeAt(position: Position, amount: number): boolean {
    const maze = this.#maze;
    if (!maze || this.mazeEntityAt(position) !== "treasure" || amount !== maze.size ||
      this.#items["weird-substance"] < amount || maze.relocations >= 300) return false;

    this.#items["weird-substance"] -= amount;
    this.#items.gold += maze.size * maze.size;
    maze.relocations += 1;
    const old = (maze.treasure[1] - maze.origin[1]) * maze.size + maze.treasure[0] - maze.origin[0];
    let next = Math.floor(this.#random() * maze.size * maze.size);
    if (maze.size * maze.size > 1 && next === old) next = (next + 1) % (maze.size * maze.size);
    maze.treasure = [maze.origin[0] + next % maze.size, maze.origin[1] + Math.floor(next / maze.size)];

    for (const cell of maze.cells) {
      for (const direction of ["right", "up"] as const) {
        const [dx, dy] = DELTAS[direction];
        const x = cell.x + dx;
        const y = cell.y + dy;
        if (x >= maze.size || y >= maze.size || !cell.walls[direction] || this.#random() >= 0.12) continue;
        cell.walls[direction] = false;
        maze.cells[y * maze.size + x].walls[OPPOSITE[direction]] = false;
      }
    }
    return true;
  }

  getSnapshot(): MazeWorldSnapshot {
    const maze = this.#maze;
    return {
      maze: maze ? {
        origin: maze.origin,
        size: maze.size,
        treasure: maze.treasure,
        cells: maze.cells.map(cell => ({
          position: [maze.origin[0] + cell.x, maze.origin[1] + cell.y] as Position,
          open: DIRECTIONS.filter(direction => !cell.walls[direction]),
        })),
      } : null,
    };
  }

  #contains(maze: Maze, position: Position): boolean {
    return position[0] >= maze.origin[0] && position[1] >= maze.origin[1] &&
      position[0] < maze.origin[0] + maze.size && position[1] < maze.origin[1] + maze.size;
  }
}
