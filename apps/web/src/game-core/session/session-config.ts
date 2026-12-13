import type { Inventory } from "../farm/items.ts";
import { INITIAL_UNLOCKED_NODES } from "../progression/progression-state.ts";
import { RESEARCH_NODES } from "../progression/research-tree.ts";

export type SessionMode = "player" | "sandbox";
export type SessionConfig = Readonly<{
  mode: SessionMode;
  initialInventory: Inventory;
  initiallyUnlocked: readonly string[];
}>;

const PLAYER_INVENTORY: Inventory = { hay: 200 };
const SANDBOX_INVENTORY: Inventory = {
  hay: 20_000, wood: 20_000, carrot: 20_000, rice: 20_000, pumpkin: 5_000, cactus: 1_000,
  gold: 1_000, bone: 1_000, power: 1_000, water: 1_000, fertilizer: 1_000, "weird-substance": 1_000,
};

/** Explicit opt-in only: a normal or missing query string always creates a player session. */
export function createSessionConfig(search: string): SessionConfig {
  const mode: SessionMode = new URLSearchParams(search).get("sandbox") === "1" ? "sandbox" : "player";
  return mode === "sandbox"
    ? {
      mode,
      initialInventory: SANDBOX_INVENTORY,
      initiallyUnlocked: RESEARCH_NODES.map(node => node.id),
    }
    : {
      mode,
      initialInventory: PLAYER_INVENTORY,
      initiallyUnlocked: INITIAL_UNLOCKED_NODES,
    };
}
