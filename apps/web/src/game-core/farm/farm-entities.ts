import { WORLD_TICKS_PER_SECOND } from "./ticks.ts";
import type { Inventory, ItemId } from "./items.ts";

export const GROUND_IDS = ["grassland", "soil", "water"] as const;
export type GroundId = (typeof GROUND_IDS)[number];

/** Every member of TFWR's `Entities` (Tooltips Code wiki page). */
export const ENTITY_IDS = [
  "apple", "bush", "cactus", "carrot", "dead-pumpkin", "dinosaur", "flower-red", "flower-blue", "flower-yellow", "grass", "hedge", "pumpkin", "sunflower", "treasure", "tree", "rice",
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

/** Growth duration in world ticks, sampled when the entity is planted. */
export type GrowthRange = Readonly<{ minTicks: number; maxTicks: number }>;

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
const fixed = (ticks: number): GrowthRange => ({ minTicks: ticks, maxTicks: ticks });

/**
 * Growth times: wiki "Plant growth". Planting costs: wiki "Entity Planting Costs" (a code-derived table that
 * disagrees with the wiki's get_cost() example for pumpkins, hence `plantCost` is flagged for carrot/pumpkin).
 * Ground rules, tree yield, pumpkin/cactus/sunflower rules: the entity pages on the wiki.
 */
export const ENTITY_DEFINITIONS: Readonly<Record<EntityId, EntityDefinition>> = {
  grass: { id: "grass", label: "Grass", behavior: "grass", grounds: ["grassland"], plantable: true, growth: fixed(10), plantCost: {}, harvestItem: "hay", baseYield: 1, unlockNode: null, unverified: ["baseYield"] },
  bush: { id: "bush", label: "Bush", behavior: "crop", grounds: BOTH_GROUNDS, plantable: true, growth: { minTicks: 64, maxTicks: 96 }, plantCost: {}, harvestItem: "wood", baseYield: 1, unlockNode: null, unverified: ["baseYield"] },
  carrot: { id: "carrot", label: "Carrot", behavior: "crop", grounds: SOIL, plantable: true, growth: { minTicks: 96, maxTicks: 144 }, plantCost: { hay: 512, wood: 512 }, harvestItem: "carrot", baseYield: 1, unlockNode: "Carrots", unverified: ["baseYield", "plantCost"] },
  rice: { id: "rice", label: "Rice", behavior: "crop", grounds: WATER, plantable: true, growth: fixed(120), plantCost: {}, harvestItem: "rice", baseYield: 1, unlockNode: null, unverified: ["baseYield", "plantCost"] },
  tree: { id: "tree", label: "Tree", behavior: "tree", grounds: BOTH_GROUNDS, plantable: true, growth: { minTicks: 112, maxTicks: 168 }, plantCost: {}, harvestItem: "wood", baseYield: 5, unlockNode: "Trees", unverified: [] },
  pumpkin: { id: "pumpkin", label: "Pumpkin", behavior: "pumpkin", grounds: SOIL, plantable: true, growth: { minTicks: 4, maxTicks: 76 }, plantCost: { carrot: 512 }, harvestItem: "pumpkin", baseYield: 1, unlockNode: "Pumpkins", unverified: ["plantCost"] },
  sunflower: { id: "sunflower", label: "Sunflower", behavior: "sunflower", grounds: SOIL, plantable: true, growth: { minTicks: 112, maxTicks: 168 }, plantCost: { carrot: 1 }, harvestItem: "power", baseYield: 1, unlockNode: "Sunflowers", unverified: ["baseYield"] },
  "flower-red": { id: "flower-red", label: "Red Flower", behavior: "flower", grounds: SOIL, plantable: true, growth: { minTicks: 96, maxTicks: 144 }, plantCost: {}, harvestItem: "hay", baseYield: 1, unlockNode: null, unverified: [] },
  "flower-blue": { id: "flower-blue", label: "Blue Flower", behavior: "flower", grounds: SOIL, plantable: true, growth: { minTicks: 96, maxTicks: 144 }, plantCost: {}, harvestItem: "hay", baseYield: 1, unlockNode: null, unverified: [] },
  "flower-yellow": { id: "flower-yellow", label: "Yellow Flower", behavior: "flower", grounds: SOIL, plantable: true, growth: { minTicks: 96, maxTicks: 144 }, plantCost: {}, harvestItem: "hay", baseYield: 1, unlockNode: null, unverified: [] },
  cactus: { id: "cactus", label: "Cactus", behavior: "cactus", grounds: SOIL, plantable: true, growth: fixed(20), plantCost: { pumpkin: 64 }, harvestItem: "cactus", baseYield: 1, unlockNode: "Cactus", unverified: [] },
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
/** Water level 0..1; growth speed is 1x at 0 and 5x at 1. One tank adds 0.25. Water decay is represented as a per-world-tick multiplier. */
export const MAX_WATER = 1;
export const WATER_PER_TANK = 0.25;
export const WATER_GROWTH_BONUS = 4;
export const WATER_DECAY_FACTOR_PER_TICK = Math.pow(0.99, 1 / WORLD_TICKS_PER_SECOND);
/** Fertilizer removes 40 world ticks from a plant's remaining grow time. */
export const FERTILIZER_TICKS = 2 * WORLD_TICKS_PER_SECOND;

/** Giant pumpkin of side n pays n^3 pumpkins up to n = 5 and 6*n^2 from n = 6 (wiki: Pumpkins). A lone pumpkin (n = 1) pays 1. */
export function giantPumpkinYield(side: number): number {
  if (!Number.isInteger(side) || side < 1) throw new RangeError(`A giant pumpkin needs a positive side, got ${side}.`);
  return side <= 5 ? side ** 3 : 6 * side ** 2;
}

/** Items that arrive on their own once their research node is unlocked: one unit every 200 world ticks. */
export type PassiveIncome = Readonly<{ item: ItemId; unlockNode: string; intervalTicks: number; amount: number; unverified?: "amount" }>;
export const PASSIVE_INCOME: readonly PassiveIncome[] = [
  { item: "water", unlockNode: "Watering", intervalTicks: 10 * WORLD_TICKS_PER_SECOND, amount: 1 },
  { item: "fertilizer", unlockNode: "Fertilizer", intervalTicks: 10 * WORLD_TICKS_PER_SECOND, amount: 1, unverified: "amount" },
];

/** Verdant starter-economy tuning: Grass research doubles Hay from grass; not a TFWR-verified numeric value. */
export const GRASS_YIELD_MULTIPLIER = 2;
export const GRASS_GROWTH_TICKS = ENTITY_DEFINITIONS.grass.growth!.minTicks;

export function isEntityId(value: unknown): value is EntityId {
  return typeof value === "string" && (ENTITY_IDS as readonly string[]).includes(value);
}
export function isGroundId(value: unknown): value is GroundId {
  return typeof value === "string" && (GROUND_IDS as readonly string[]).includes(value);
}
