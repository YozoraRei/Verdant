/** Original VERDANT mechanic (not in TFWR): scarecrows act along chess-queen lines. */
import type { Position } from "../drone/drone-state.ts";

/** Distance in tiles along a row, column or diagonal; null when `tile` is not on a queen line. */
export function queenDistance([ax, ay]: Position, [bx, by]: Position): number | null {
  const dx = Math.abs(ax - bx), dy = Math.abs(ay - by);
  return dx === 0 || dy === 0 || dx === dy ? Math.max(dx, dy) : null;
}

/** 1 + 1/(1+d): 2x on the scarecrow, 1.5x adjacent, tending to 1x. Highest wins; no stacking. */
export function yieldMultiplier(scarecrows: readonly Position[], tile: Position): number {
  return scarecrows.reduce((best, crow) => {
    const d = queenDistance(crow, tile);
    return d === null ? best : Math.max(best, 1 + 1 / (1 + d));
  }, 1);
}

/** The puzzle: exactly N scarecrows on an N×N farm, none sharing a row, column or diagonal. */
export function isNQueensSolved(scarecrows: readonly Position[], n: number): boolean {
  return scarecrows.length === n && scarecrows.every((a, i) => scarecrows.slice(i + 1).every(b => queenDistance(a, b) === null));
}

export function canSolveWith(n: number, fixed: Position): boolean {
  const place = (placed: Position[], row: number): boolean => {
    if (row === n) return true;
    if (row === fixed[1]) return place(placed, row + 1);
    for (let x = 0; x < n; x += 1) {
      if (placed.every(other => queenDistance(other, [x, row]) === null) && place([...placed, [x, row]], row + 1)) return true;
    }
    return false;
  };
  return place([fixed], 0);
}

/** Random first tile that keeps the puzzle solvable. From N=7 up every tile qualifies (tested to 10). */
export function firstScarecrowTile(n: number, random: () => number): Position {
  const all = Array.from({ length: n * n }, (_, i): Position => [i % n, Math.floor(i / n)]);
  const solvable = n <= 6 ? all.filter(tile => canSolveWith(n, tile)) : all;
  const pool = solvable.length > 0 ? solvable : all;
  return pool[Math.floor(random() * pool.length)]!;
}
