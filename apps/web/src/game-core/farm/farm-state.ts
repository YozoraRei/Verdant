import { assertValidBounds, isInsideFarm, type FarmBounds } from "./farm-bounds.ts";
import { ENTITY_DEFINITIONS, type EntityId, type GroundId } from "./farm-entities.ts";
import { ITEM_IDS, type Inventory, type ItemId } from "./items.ts";
import { formatPosition, type Position } from "../drone/drone-state.ts";

export type TileEntity = Readonly<{ type: EntityId; plantedAtTick: number; mature: boolean }>;
export type TileSnapshot = Readonly<{ ground: GroundId; entity: TileEntity | null }>;
export type FarmSnapshot = Readonly<{
  tick: number;
  bounds: FarmBounds;
  /** Row-major: index = y * width + x. */
  tiles: readonly TileSnapshot[];
  inventory: Readonly<Record<ItemId, number>>;
}>;

export type HarvestResult = Readonly<{ harvested: false }> | Readonly<{ harvested: true; entity: EntityId; gained: Inventory }>;
export type PlantRefusal = "occupied" | "wrong-ground" | "cannot-afford";
export type PlantResult = Readonly<{ planted: true }> | Readonly<{ planted: false; reason: PlantRefusal }>;

type MutableTile = { ground: GroundId; entity: { type: EntityId; plantedAtTick: number } | null };

/**
 * Authoritative farm simulation: ground, entities, growth time and inventory.
 * Time is a deterministic tick counter advanced by Game Core as actions execute;
 * the wall clock never affects growth. This class knows nothing about Python,
 * unlocks, or rendering.
 */
export class FarmState {
  readonly bounds: FarmBounds;
  #tick = 0;
  readonly #tiles: MutableTile[];
  readonly #inventory: Record<ItemId, number>;
  readonly #listeners = new Set<() => void>();
  #snapshot: FarmSnapshot;

  constructor(bounds: FarmBounds, initialInventory: Inventory = {}) {
    assertValidBounds(bounds);
    this.bounds = bounds;
    this.#tiles = Array.from({ length: bounds.width * bounds.height }, () => ({
      ground: "grassland" as GroundId,
      entity: { type: "grass" as EntityId, plantedAtTick: -ENTITY_DEFINITIONS.grass.growthTicks },
    }));
    this.#inventory = Object.fromEntries(ITEM_IDS.map(id => [id, 0])) as Record<ItemId, number>;
    for (const id of ITEM_IDS) this.#inventory[id] = initialInventory[id] ?? 0;
    this.#snapshot = this.#buildSnapshot();
  }

  get tick(): number {
    return this.#tick;
  }

  getSnapshot = (): FarmSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  groundAt(position: Position): GroundId {
    return this.#tile(position).ground;
  }

  entityAt(position: Position): TileEntity | null {
    const tile = this.#tile(position);
    return tile.entity ? this.#describe(tile.entity) : null;
  }

  canHarvestAt(position: Position): boolean {
    return this.entityAt(position)?.mature === true;
  }

  itemCount(item: ItemId): number {
    return this.#inventory[item];
  }

  canAfford(cost: Inventory): boolean {
    return ITEM_IDS.every(id => this.#inventory[id] >= (cost[id] ?? 0));
  }

  /** Time passes: entities grow and empty grassland sprouts grass. */
  advance(ticks: number): void {
    if (!Number.isInteger(ticks) || ticks < 0) throw new RangeError(`Cannot advance the farm by ${ticks} ticks.`);
    if (ticks === 0) return;
    this.#tick += ticks;
    this.#publish();
  }

  harvestAt(position: Position): HarvestResult {
    const tile = this.#tile(position);
    if (!tile.entity || !this.#describe(tile.entity).mature) return { harvested: false };
    const entity = tile.entity.type;
    const gained = ENTITY_DEFINITIONS[entity].yield;
    for (const id of ITEM_IDS) this.#inventory[id] += gained[id] ?? 0;
    tile.entity = null;
    this.#regrow(tile);
    this.#publish();
    return { harvested: true, entity, gained };
  }

  plantAt(position: Position, entity: EntityId): PlantResult {
    const tile = this.#tile(position);
    const definition = ENTITY_DEFINITIONS[entity];
    if (tile.entity) return { planted: false, reason: "occupied" };
    if (tile.ground !== definition.ground) return { planted: false, reason: "wrong-ground" };
    if (!this.canAfford(definition.plantCost)) return { planted: false, reason: "cannot-afford" };
    for (const id of ITEM_IDS) this.#inventory[id] -= definition.plantCost[id] ?? 0;
    tile.entity = { type: entity, plantedAtTick: this.#tick };
    this.#publish();
    return { planted: true };
  }

  /** Toggles grassland <-> soil. Tilling clears whatever was growing on the tile. */
  tillAt(position: Position): GroundId {
    const tile = this.#tile(position);
    tile.ground = tile.ground === "grassland" ? "soil" : "grassland";
    tile.entity = null;
    this.#regrow(tile);
    this.#publish();
    return tile.ground;
  }

  #regrow(tile: MutableTile): void {
    if (tile.ground === "grassland" && tile.entity === null) {
      tile.entity = { type: "grass", plantedAtTick: this.#tick };
    }
  }

  #describe(entity: { type: EntityId; plantedAtTick: number }): TileEntity {
    const mature = this.#tick - entity.plantedAtTick >= ENTITY_DEFINITIONS[entity.type].growthTicks;
    return { type: entity.type, plantedAtTick: entity.plantedAtTick, mature };
  }

  #tile(position: Position): MutableTile {
    if (!isInsideFarm(position[0], position[1], this.bounds)) {
      throw new RangeError(`Tile ${formatPosition(position)} is outside the farm.`);
    }
    return this.#tiles[position[1] * this.bounds.width + position[0]];
  }

  #buildSnapshot(): FarmSnapshot {
    return {
      tick: this.#tick,
      bounds: this.bounds,
      tiles: this.#tiles.map(tile => ({
        ground: tile.ground,
        entity: tile.entity ? this.#describe(tile.entity) : null,
      })),
      inventory: { ...this.#inventory },
    };
  }

  #publish(): void {
    this.#snapshot = this.#buildSnapshot();
    this.#listeners.forEach(listener => listener());
  }
}
