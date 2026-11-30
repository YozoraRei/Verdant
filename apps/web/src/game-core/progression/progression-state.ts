import { RESEARCH_NODES, RESEARCH_ROOT_ID, researchParentOf } from "./research-tree.ts";

/**
 * What a new player can already use: movement (Expand) and the world size.
 * Everything else, including harvest(), is unlocked through ProgressionState.unlock.
 */
export const INITIAL_UNLOCKED_NODES: readonly string[] = ["Loops", "Speed", "Expand"];

export type NodeStatus = "unlocked" | "available" | "locked";
export type ProgressionSnapshot = Readonly<{ unlocked: ReadonlySet<string> }>;

export type UnlockResult =
  | Readonly<{ ok: true; alreadyUnlocked: boolean }>
  | Readonly<{ ok: false; reason: "unknown-node" | "parent-locked"; message: string }>;

/**
 * The only owner of unlock state. Game Core reads it to authorize Game API calls;
 * the research UI reads it to draw the tree. Unlocking never touches farm state.
 * Lessons (not implemented yet) will call `unlock` when a lesson is completed.
 */
export class ProgressionState {
  readonly #unlocked: Set<string>;
  readonly #listeners = new Set<() => void>();
  #snapshot: ProgressionSnapshot;

  constructor(initiallyUnlocked: readonly string[] = INITIAL_UNLOCKED_NODES) {
    this.#unlocked = new Set();
    for (const id of initiallyUnlocked) {
      if (!RESEARCH_NODES.some(node => node.id === id)) throw new RangeError(`Unknown research node "${id}".`);
      this.#unlocked.add(id);
    }
    this.#snapshot = { unlocked: new Set(this.#unlocked) };
  }

  getSnapshot = (): ProgressionSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  isUnlocked(nodeId: string): boolean {
    return this.#unlocked.has(nodeId);
  }

  status(nodeId: string): NodeStatus {
    if (this.#unlocked.has(nodeId)) return "unlocked";
    const parent = researchParentOf(nodeId);
    return parent === null || this.#unlocked.has(parent) ? "available" : "locked";
  }

  unlock(nodeId: string): UnlockResult {
    if (!RESEARCH_NODES.some(node => node.id === nodeId)) {
      return { ok: false, reason: "unknown-node", message: `There is no research node called "${nodeId}".` };
    }
    if (this.#unlocked.has(nodeId)) return { ok: true, alreadyUnlocked: true };
    const parent = researchParentOf(nodeId);
    if (parent !== null && !this.#unlocked.has(parent)) {
      return { ok: false, reason: "parent-locked", message: `Unlock "${parent}" before "${nodeId}".` };
    }
    this.#unlocked.add(nodeId);
    this.#snapshot = { unlocked: new Set(this.#unlocked) };
    this.#listeners.forEach(listener => listener());
    return { ok: true, alreadyUnlocked: false };
  }
}

export { RESEARCH_ROOT_ID };
