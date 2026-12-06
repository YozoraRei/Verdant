/** Every resource the farm can hold. The inventory UI and the Game API share this list. */
export const ITEM_IDS = [
  "hay", "wheat", "rice", "wood", "carrot", "pumpkin", "cactus", "gold", "bone", "power", "water", "fertilizer", "weird-substance", "honey", "milk", "wool", "eggs", "beef", "mutton", "pork", "chicken-meat", "duck-meat",
] as const;
export type ItemId = (typeof ITEM_IDS)[number];

export type Inventory = Readonly<Partial<Record<ItemId, number>>>;

export function isItemId(value: unknown): value is ItemId {
  return typeof value === "string" && (ITEM_IDS as readonly string[]).includes(value);
}

/**
 * Research node that makes an item "unlocked" for num_unlocked(Items.X). Derived from the in-game item
 * descriptions ("Obtained by harvesting sunflowers", ...); the wiki does not publish this table.
 * null = available from the start.
 */
export const ITEM_UNLOCK_NODES: Readonly<Record<ItemId, string | null>> = {
  hay: null, wheat: null, rice: null, wood: null, carrot: "Carrots", pumpkin: "Pumpkins", cactus: "Cactus", gold: "Mazes", bone: "Dinosaurs",
  power: "Sunflowers", water: "Watering", fertilizer: "Fertilizer", "weird-substance": "Mazes", honey: null, milk: null, wool: null, eggs: null, beef: null, mutton: null, pork: null, "chicken-meat": null, "duck-meat": null,
};
