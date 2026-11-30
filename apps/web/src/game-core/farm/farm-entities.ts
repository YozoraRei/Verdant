import type { Inventory } from "./items.ts";

export const GROUND_IDS = ["grassland", "soil"] as const;
export type GroundId = (typeof GROUND_IDS)[number];

export const ENTITY_IDS = ["grass", "carrot"] as const;
export type EntityId = (typeof ENTITY_IDS)[number];

export type EntityDefinition = Readonly<{
  id: EntityId;
  label: string;
  /** The only ground this entity can grow on. */
  ground: GroundId;
  /** Game ticks between planting and being harvestable. */
  growthTicks: number;
  plantCost: Inventory;
  yield: Inventory;
  /** Research node that must be unlocked before this entity can be planted; null = always available. */
  unlockNode: string | null;
}>;

/**
 * Rules for every entity. All numbers are game-design knobs, not claims of parity
 * with The Farmer Was Replaced; tune them here without touching Game API code.
 */
export const ENTITY_DEFINITIONS: Readonly<Record<EntityId, EntityDefinition>> = {
  grass: { id: "grass", label: "Grass", ground: "grassland", growthTicks: 3, plantCost: {}, yield: { hay: 1 }, unlockNode: null },
  carrot: { id: "carrot", label: "Carrot", ground: "soil", growthTicks: 6, plantCost: { hay: 2 }, yield: { carrot: 2 }, unlockNode: "Carrots" },
};

export function isEntityId(value: unknown): value is EntityId {
  return typeof value === "string" && (ENTITY_IDS as readonly string[]).includes(value);
}
export function isGroundId(value: unknown): value is GroundId {
  return typeof value === "string" && (GROUND_IDS as readonly string[]).includes(value);
}
