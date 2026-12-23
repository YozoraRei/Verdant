import { RESEARCH_NODES, RESEARCH_ROOT_ID, researchParentOf } from "./research-tree.ts";

/**
 * TEMPORARY SANDBOX MODE: unlock every research node so the default demo can exercise every Game API.
 * Before a player-facing progression release, restore the TFWR research graph and balance its costs/parents here.
 */
export const INITIAL_UNLOCKED_NODES: readonly string[] = [RESEARCH_ROOT_ID];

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

  /** Restore persisted progression, ignoring unknown node ids from stale or malformed data. */
  restoreUnlockedNodes(nodeIds: readonly string[]): void {
    this.#unlocked.clear();
    for (const id of nodeIds) if (RESEARCH_NODES.some(node => node.id === id)) this.#unlocked.add(id);
    if (!this.#unlocked.has(RESEARCH_ROOT_ID)) this.#unlocked.add(RESEARCH_ROOT_ID);
    this.#snapshot = { unlocked: new Set(this.#unlocked) };
    this.#listeners.forEach(listener => listener());
  }

  /** The Upgrade Tree is archived: nothing is gated. Saved node ids are still kept and persisted unchanged. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isUnlocked(_nodeId: string): boolean {
    return true;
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
    // TEMPORARY SANDBOX MODE: unlocks are independent of gameplay and parent prerequisites.
    // Reintroduce TFWR parent/cost checks after research-tree economy and lesson progression are balanced.
    this.#unlocked.add(nodeId);
    this.#snapshot = { unlocked: new Set(this.#unlocked) };
    this.#listeners.forEach(listener => listener());
    return { ok: true, alreadyUnlocked: false };
  }
}

export { RESEARCH_ROOT_ID };
