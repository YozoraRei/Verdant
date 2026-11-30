/** Every resource the farm can hold. The inventory UI and the Game API share this list. */
export const ITEM_IDS = [
  "hay", "wood", "carrot", "pumpkin", "cactus", "gold", "bone", "power", "water", "fertilizer", "weird-substance",
] as const;
export type ItemId = (typeof ITEM_IDS)[number];

export type Inventory = Readonly<Partial<Record<ItemId, number>>>;

export function isItemId(value: unknown): value is ItemId {
  return typeof value === "string" && (ITEM_IDS as readonly string[]).includes(value);
}
