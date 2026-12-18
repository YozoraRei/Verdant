/**
 * Dinosaur Hat rules: an apple appears under the wearer; leaving it grows the tail by one and the next apple appears.
 * The wearer cannot cross the farm edge or its own tail. Taking the hat off turns a tail of n into n² Bone.
 */
import { wrappedStep, type Direction, type Position } from "../drone/drone-state.ts";
import type { FarmBounds } from "./farm-bounds.ts";
import type { RandomSource } from "./rng.ts";

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

export class DinosaurHunt {
  /** Newest segment first. Its length is the tail length. */
  #tail: Position[] = [];
  #apple: Position | null = null;
  #next: Position | null = null;
  readonly #bounds: FarmBounds;
  readonly #random: RandomSource;
  readonly #buyApple: () => boolean;
  readonly owner: object;

  constructor(owner: object, start: Position, bounds: FarmBounds, random: RandomSource, buyApple: () => boolean) {
    this.owner = owner;
    this.#bounds = bounds;
    this.#random = random;
    this.#buyApple = buyApple;
    this.#spawn(start, start);
  }

  get length(): number { return this.#tail.length; }

  /** Read-only positions consumed by the scene's lightweight placeholder renderer. */
  get tail(): readonly Position[] { return this.#tail.map(([x, y]) => [x, y] as const); }
  get apple(): Position | null { return this.#apple ? [this.#apple[0], this.#apple[1]] : null; }

  #tailAfterLeaving(from: Position): Position[] {
    const grows = this.#apple !== null && same(this.#apple, from);
    return [from, ...this.#tail].slice(0, this.#tail.length + (grows ? 1 : 0));
  }

  canMove(from: Position, direction: Direction): boolean {
    const step = wrappedStep(from, direction, this.#bounds);
    return !step.wrapped && !this.#tailAfterLeaving(from).some(segment => same(segment, step.to));
  }

  /** Call only after canMove() was true. */
  moved(from: Position, to: Position): void {
    const ate = this.#apple !== null && same(this.#apple, from);
    this.#tail = this.#tailAfterLeaving(from);
    if (ate) this.#spawn(this.#next, to);
  }

  #spawn(preferred: Position | null, drone: Position): void {
    this.#apple = null;
    this.#next = null;
    const free: Position[] = [];
    for (let y = 0; y < this.#bounds.height; y += 1) {
      for (let x = 0; x < this.#bounds.width; x += 1) {
        const tile: Position = [x, y];
        if (!this.#tail.some(segment => same(segment, tile))) free.push(tile);
      }
    }
    const pick = (tiles: Position[]) => tiles[Math.floor(this.#random() * tiles.length)] ?? null;
    const apple = preferred && free.some(tile => same(tile, preferred)) ? preferred : pick(free.filter(tile => !same(tile, drone))) ?? pick(free);
    if (!apple || !this.#buyApple()) return;
    this.#apple = apple;
    this.#next = pick(free.filter(tile => !same(tile, apple)));
  }

  /** Standing on the apple tells where the next one will appear. */
  measure(at: Position): Position | null {
    return this.#apple && same(this.#apple, at) ? this.#next : null;
  }

  entityAt(at: Position): "apple" | "dinosaur" | null {
    if (this.#tail.some(segment => same(segment, at))) return "dinosaur";
    return this.#apple && same(this.#apple, at) ? "apple" : null;
  }
}
