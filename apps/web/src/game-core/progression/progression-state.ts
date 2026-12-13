import type { Inventory, ItemId } from "../farm/items.ts";
import { ITEM_IDS } from "../farm/items.ts";
import { RESEARCH_NODES, RESEARCH_ROOT_ID, researchParentOf } from "./research-tree.ts";

/** Player sessions begin at the root. Use ?sandbox=1 for the developer-only all-unlocked fixture. */
export const INITIAL_UNLOCKED_NODES: readonly string[] = [RESEARCH_ROOT_ID];

export type NodeStatus = "unlocked" | "available" | "locked";
export type ProgressionSnapshot = Readonly<{ unlocked: ReadonlySet<string> }>;

export type UnlockResult =
  | Readonly<{ ok: true; alreadyUnlocked: boolean; spent: Inventory }>
  | Readonly<{ ok: false; reason: "unknown-node" | "parent-locked" | "insufficient-resources"; message: string }>;

const RESOURCE_NAMES: Readonly<Record<string, ItemId>> = {
  hay: "hay",
  wood: "wood",
  carrot: "carrot",
  pumpkin: "pumpkin",
  gold: "gold",
  bone: "bone",
  cactus: "cactus",
  "weird substance": "weird-substance",
};

/** Convert the human-readable research cost into the exact inventory transaction. */
export function researchCost(nodeId: string): Inventory {
  const node = RESEARCH_NODES.find(candidate => candidate.id === nodeId);
  if (!node) return {};
  const cost: Partial<Record<ItemId, number>> = {};
  const expression = /(\d[\d,]*)\s+(Weird Substance|Hay|Wood|Carrot|Pumpkin|Gold|Bone|Cactus)/gi;
  let consumed = "";
  for (const match of node.cost.matchAll(expression)) {
    const label = match[2].toLowerCase();
    const item = RESOURCE_NAMES[label];
    if (!item) throw new Error(`Unknown research resource "${match[2]}" on ${nodeId}.`);
    cost[item] = (cost[item] ?? 0) + Number(match[1].replaceAll(",", ""));
    consumed += match[0];
  }
  const residue = node.cost.replace(expression, "").replace(/[+\s]/g, "");
  if (residue.length > 0) throw new Error(`Could not parse research cost "${node.cost}" for ${nodeId}.`);
  return cost;
}

function costLabel(cost: Inventory): string {
  return ITEM_IDS.filter(item => (cost[item] ?? 0) > 0)
    .map(item => `${(cost[item] ?? 0).toLocaleString()} ${item.replaceAll("-", " ")}`)
    .join(" + ");
}

/**
 * Owns unlock state. It validates the research graph and delegates the atomic
 * inventory debit to the farm so resource spending and unlock publication cannot diverge.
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

  unlock(
    nodeId: string,
    inventory: Inventory,
    spend: (cost: Inventory) => boolean,
  ): UnlockResult {
    const node = RESEARCH_NODES.find(candidate => candidate.id === nodeId);
    if (!node) {
      return { ok: false, reason: "unknown-node", message: `There is no research node called "${nodeId}".` };
    }
    if (this.#unlocked.has(nodeId)) return { ok: true, alreadyUnlocked: true, spent: {} };

    const parent = researchParentOf(nodeId);
    if (parent !== null && !this.#unlocked.has(parent)) {
      return { ok: false, reason: "parent-locked", message: `Unlock "${parent}" before researching "${node.label}".` };
    }

    const cost = researchCost(nodeId);
    const missing = ITEM_IDS.filter(item => (inventory[item] ?? 0) < (cost[item] ?? 0));
    if (missing.length > 0) {
      const details = missing.map(item =>
        `${item.replaceAll("-", " ")}: need ${(cost[item] ?? 0).toLocaleString()}, have ${(inventory[item] ?? 0).toLocaleString()}`,
      ).join(", ");
      return { ok: false, reason: "insufficient-resources", message: `Not enough resources to unlock ${node.label}. ${details}.` };
    }

    if (!spend(cost)) {
      return { ok: false, reason: "insufficient-resources", message: `Resources changed before ${node.label} could be unlocked. Try again.` };
    }

    this.#unlocked.add(nodeId);
    this.#snapshot = { unlocked: new Set(this.#unlocked) };
    this.#listeners.forEach(listener => listener());
    return { ok: true, alreadyUnlocked: false, spent: cost };
  }
}

export { RESEARCH_ROOT_ID };
