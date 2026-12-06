import { WORLD_TICKS_PER_SECOND } from "./ticks.ts";
import type { Inventory, ItemId } from "./items.ts";

export const GROUND_IDS = ["grassland", "soil", "water"] as const;
export type GroundId = (typeof GROUND_IDS)[number];

/** Every member of TFWR's `Entities` (Tooltips Code wiki page). */
export const ENTITY_IDS = [
  "apple", "bush", "cactus", "carrot", "dead-pumpkin", "dinosaur", "flower-red", "flower-blue", "flower-yellow", "grass", "hedge", "pumpkin", "sunflower", "treasure", "tree", "wheat", "rice",
] as const;
export type EntityId = (typeof ENTITY_IDS)[number];

/**
 * Entities do not share one lifecycle, so behaviour is a closed set that FarmState switches on:
 * - grass: grows by itself on grassland and regrows after harvest
 * - crop: plain grow-then-harvest plant (bush, carrot)
 * - tree: growth is slowed by neighbouring trees
 * - pumpkin: may die on maturity, merges into giant pumpkins
 * - sunflower: petals, Power, 8x bonus
 * - flower: simple coloured forage flowers
 * - cactus: size 0-9, sorted chain harvest
 * - remains: dead pumpkin; never grows, nothing to harvest
 * - special: part of mazes / dinosaurs; modelled but not simulated yet
 */
export type EntityBehavior = "grass" | "crop" | "tree" | "pumpkin" | "sunflower" | "flower" | "cactus" | "remains" | "special";

/** Growth time is uniform in [minSeconds, maxSeconds] (wiki: Plant growth), sampled when the entity is planted. */
export type GrowthRange = Readonly<{ minSeconds: number; maxSeconds: number }>;

/** Data fields whose value could not be confirmed from TFWR references; see docs/references/tfwr-verification.md. */
export type UnverifiedField = "baseYield" | "plantCost";

export type EntityDefinition = Readonly<{
  id: EntityId;
  label: string;
  behavior: EntityBehavior;
  /** Grounds this entity can be planted on. */
  grounds: readonly GroundId[];
  /** False for entities the player cannot create with plant() in the current scope (remains, maze and dinosaur parts). */
  plantable: boolean;
  /** null = the entity never grows (dead pumpkin, maze and dinosaur parts). */
  growth: GrowthRange | null;
  plantCost: Inventory;
  /** Item produced by a plain harvest; null when nothing is produced by the generic rule. */
  harvestItem: ItemId | null;
  /** Items per plain harvest (before the entity-specific rules: giant pumpkin, cactus chain, sunflower bonus). */
  baseYield: number;
  /** Research node needed to plant it; null = no extra requirement beyond plant() itself. */
  unlockNode: string | null;
  unverified: readonly UnverifiedField[];
}>;

const BOTH_GROUNDS: readonly GroundId[] = ["grassland", "soil"];
const SOIL: readonly GroundId[] = ["soil"];
const WATER: readonly GroundId[] = ["water"];
const fixed = (seconds: number): GrowthRange => ({ minSeconds: seconds, maxSeconds: seconds });

/**
 * Growth times: wiki "Plant growth". Planting costs: wiki "Entity Planting Costs" (a code-derived table that
 * disagrees with the wiki's get_cost() example for pumpkins, hence `plantCost` is flagged for carrot/pumpkin).
 * Ground rules, tree yield, pumpkin/cactus/sunflower rules: the entity pages on the wiki.
 */
export const ENTITY_DEFINITIONS: Readonly<Record<EntityId, EntityDefinition>> = {
  grass: { id: "grass", label: "Grass", behavior: "grass", grounds: ["grassland"], plantable: true, growth: fixed(0.5), plantCost: {}, harvestItem: "hay", baseYield: 1, unlockNode: null, unverified: ["baseYield"] },
  bush: { id: "bush", label: "Bush", behavior: "crop", grounds: BOTH_GROUNDS, plantable: true, growth: { minSeconds: 3.2, maxSeconds: 4.8 }, plantCost: {}, harvestItem: "wood", baseYield: 1, unlockNode: null, unverified: ["baseYield"] },
  carrot: { id: "carrot", label: "Carrot", behavior: "crop", grounds: SOIL, plantable: true, growth: { minSeconds: 4.8, maxSeconds: 7.2 }, plantCost: { hay: 512, wood: 512 }, harvestItem: "carrot", baseYield: 1, unlockNode: "Carrots", unverified: ["baseYield", "plantCost"] },
  wheat: { id: "wheat", label: "Wheat", behavior: "crop", grounds: SOIL, plantable: true, growth: fixed(5), plantCost: {}, harvestItem: "wheat", baseYield: 1, unlockNode: null, unverified: ["baseYield", "plantCost"] },
  rice: { id: "rice", label: "Rice", behavior: "crop", grounds: WATER, plantable: true, growth: fixed(6), plantCost: {}, harvestItem: "rice", baseYield: 1, unlockNode: null, unverified: ["baseYield", "plantCost"] },
  tree: { id: "tree", label: "Tree", behavior: "tree", grounds: BOTH_GROUNDS, plantable: true, growth: { minSeconds: 5.6, maxSeconds: 8.4 }, plantCost: {}, harvestItem: "wood", baseYield: 5, unlockNode: "Trees", unverified: [] },
  pumpkin: { id: "pumpkin", label: "Pumpkin", behavior: "pumpkin", grounds: SOIL, plantable: true, growth: { minSeconds: 0.2, maxSeconds: 3.8 }, plantCost: { carrot: 512 }, harvestItem: "pumpkin", baseYield: 1, unlockNode: "Pumpkins", unverified: ["plantCost"] },
  sunflower: { id: "sunflower", label: "Sunflower", behavior: "sunflower", grounds: SOIL, plantable: true, growth: { minSeconds: 5.6, maxSeconds: 8.4 }, plantCost: { carrot: 1 }, harvestItem: "power", baseYield: 1, unlockNode: "Sunflowers", unverified: ["baseYield"] },
  "flower-red": { id: "flower-red", label: "Red Flower", behavior: "flower", grounds: SOIL, plantable: true, growth: { minSeconds: 4.8, maxSeconds: 7.2 }, plantCost: {}, harvestItem: "hay", baseYield: 1, unlockNode: null, unverified: [] },
  "flower-blue": { id: "flower-blue", label: "Blue Flower", behavior: "flower", grounds: SOIL, plantable: true, growth: { minSeconds: 4.8, maxSeconds: 7.2 }, plantCost: {}, harvestItem: "hay", baseYield: 1, unlockNode: null, unverified: [] },
  "flower-yellow": { id: "flower-yellow", label: "Yellow Flower", behavior: "flower", grounds: SOIL, plantable: true, growth: { minSeconds: 4.8, maxSeconds: 7.2 }, plantCost: {}, harvestItem: "hay", baseYield: 1, unlockNode: null, unverified: [] },
  cactus: { id: "cactus", label: "Cactus", behavior: "cactus", grounds: SOIL, plantable: true, growth: fixed(1), plantCost: { pumpkin: 64 }, harvestItem: "cactus", baseYield: 1, unlockNode: "Cactus", unverified: [] },
  "dead-pumpkin": { id: "dead-pumpkin", label: "Dead Pumpkin", behavior: "remains", grounds: SOIL, plantable: false, growth: null, plantCost: {}, harvestItem: null, baseYield: 0, unlockNode: null, unverified: [] },
  hedge: { id: "hedge", label: "Hedge", behavior: "special", grounds: BOTH_GROUNDS, plantable: false, growth: null, plantCost: { "weird-substance": 32 }, harvestItem: null, baseYield: 0, unlockNode: "Mazes", unverified: [] },
  treasure: { id: "treasure", label: "Treasure", behavior: "special", grounds: BOTH_GROUNDS, plantable: false, growth: null, plantCost: { "weird-substance": 32 }, harvestItem: "gold", baseYield: 0, unlockNode: "Mazes", unverified: [] },
  apple: { id: "apple", label: "Apple", behavior: "special", grounds: BOTH_GROUNDS, plantable: false, growth: null, plantCost: { cactus: 64 }, harvestItem: null, baseYield: 0, unlockNode: "Dinosaurs", unverified: [] },
  dinosaur: { id: "dinosaur", label: "Dinosaur", behavior: "special", grounds: BOTH_GROUNDS, plantable: false, growth: null, plantCost: {}, harvestItem: "bone", baseYield: 0, unlockNode: "Dinosaurs", unverified: [] },
};

/** Sunflowers have 7 to 15 petals. At least 10 sunflowers on the farm + harvesting the one with the most petals = 8x Power. */
export const SUNFLOWER_PETALS = { min: 7, max: 15 } as const;
export const SUNFLOWER_BONUS_MIN_FLOWERS = 10;
export const SUNFLOWER_BONUS_MULTIPLIER = 8;
/** Cacti come in sizes 0..9; harvesting n cacti at once pays n^2. */
export const CACTUS_SIZES = { min: 0, max: 9 } as const;
/** About 1 in 5 pumpkins dies when it finishes growing. */
export const PUMPKIN_DEATH_CHANCE = 0.2;
/** Growth time doubles for every tree on a tile directly north, east, south or west. */
export const TREE_NEIGHBOR_SLOWDOWN = 2;
/** Water level 0..1; growth speed is 1x at 0 and 5x at 1. One tank adds 0.25. The ground loses 1% of its water per second on average. */
export const MAX_WATER = 1;
export const WATER_PER_TANK = 0.25;
export const WATER_GROWTH_BONUS = 4;
export const WATER_DECAY_PER_SECOND = 0.01;
/** Fertilizer removes 2 s from a plant's remaining grow time. */
export const FERTILIZER_SECONDS = 2;

/** Giant pumpkin of side n pays n^3 pumpkins up to n = 5 and 6*n^2 from n = 6 (wiki: Pumpkins). A lone pumpkin (n = 1) pays 1. */
export function giantPumpkinYield(side: number): number {
  if (!Number.isInteger(side) || side < 1) throw new RangeError(`A giant pumpkin needs a positive side, got ${side}.`);
  return side <= 5 ? side ** 3 : 6 * side ** 2;
}

/** Items that arrive on their own once their research node is unlocked: one unit every 10 s (wiki: Watering, Items). */
export type PassiveIncome = Readonly<{ item: ItemId; unlockNode: string; intervalSeconds: number; amount: number; unverified?: "amount" }>;
export const PASSIVE_INCOME: readonly PassiveIncome[] = [
  { item: "water", unlockNode: "Watering", intervalSeconds: 10, amount: 1 },
  { item: "fertilizer", unlockNode: "Fertilizer", intervalSeconds: 10, amount: 1, unverified: "amount" },
];

export const GRASS_GROWTH_TICKS = Math.round(ENTITY_DEFINITIONS.grass.growth!.minSeconds * WORLD_TICKS_PER_SECOND);

export function isEntityId(value: unknown): value is EntityId {
  return typeof value === "string" && (ENTITY_IDS as readonly string[]).includes(value);
}
export function isGroundId(value: unknown): value is GroundId {
  return typeof value === "string" && (GROUND_IDS as readonly string[]).includes(value);
}
