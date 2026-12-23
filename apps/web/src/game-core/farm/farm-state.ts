import { assertValidBounds, isInsideFarm, type FarmBounds } from "./farm-bounds.ts";
import {
  CACTUS_SIZES, ENTITY_DEFINITIONS, FERTILIZER_TICKS, GRASS_GROWTH_TICKS, MAX_WATER, PASSIVE_INCOME, PUMPKIN_DEATH_CHANCE,
  SUNFLOWER_BONUS_MIN_FLOWERS, SUNFLOWER_BONUS_MULTIPLIER, SUNFLOWER_PETALS, TREE_NEIGHBOR_SLOWDOWN, WATER_DECAY_FACTOR_PER_TICK,
  WATER_GROWTH_BONUS, WATER_PER_TANK, giantPumpkinYield, type EntityId, type GroundId,
} from "./farm-entities.ts";
import { ITEM_IDS, type Inventory, type ItemId } from "./items.ts";
import { randomBetween, randomInteger, type RandomSource } from "./rng.ts";
import { TICKS_PER_POWER, WORLD_TICKS_PER_SECOND } from "./ticks.ts";
import { formatPosition, type Direction, type Position } from "../drone/drone-state.ts";
import { FarmMaze, type MazeSnapshot } from "./maze.ts";
import { DinosaurHunt } from "./dinosaur.ts";
import { firstScarecrowTile, isNQueensSolved, yieldMultiplier } from "./scarecrow.ts";

export type TileEntity = Readonly<{
  type: EntityId;
  plantedAtTick: number;
  /** Fully grown and harvestable. Always false for a dead pumpkin. */
  mature: boolean;
  /** Growth accumulated in world ticks, exposed for the hover/debug inspector. */
  growthProgressTicks: number;
  /** Total growth time required in world ticks; 0 for entities without growth. */
  growthRequiredTicks: number;
  /** Sunflowers only: 7-15. */
  petals?: number;
  /** Cacti only: 0-9. */
  size?: number;
  
}>;
export type TileSnapshot = Readonly<{ ground: GroundId; /** 0..1 */ water: number; entity: TileEntity | null }>;
export type FarmSnapshot = Readonly<{
  /** Autonomous world tick count (20 ticks per game-time second). */
  tick: number;
  /** Game time in seconds (what get_time() reports). */
  seconds: number;
  bounds: FarmBounds;
  /** Row-major: index = y * width + x. */
  tiles: readonly TileSnapshot[];
  inventory: Readonly<Record<ItemId, number>>;
  
  
} & { maze: MazeSnapshot | null; scarecrows: readonly Position[] }>;





export type FarmRenderState = {alpha:number;};

export type HarvestResult =
  | Readonly<{ harvested: false }>
  | Readonly<{
    harvested: true;
    /** The entity that was under the drone. */
    entity: EntityId;
    gained: Inventory;
    /** The entity was not ready (or dead): harvesting destroyed it and paid nothing. */
    destroyed: boolean;
    /** Every tile that was emptied: more than one for a giant pumpkin or a sorted cactus chain. */
    cleared: readonly Position[];
  }>;
export type PlantRefusal = "occupied" | "wrong-ground" | "cannot-afford" | "unsupported";
export type PlantResult = Readonly<{ planted: true }> | Readonly<{ planted: false; reason: PlantRefusal }>;

export type FarmOptions = Readonly<{
  /** Source of all randomness (growth times, petals, cactus sizes, pumpkin deaths). Defaults to Math.random. */
  random?: RandomSource;
  /** Research lookup for items that arrive by themselves (water, fertilizer). Defaults to "nothing unlocked". */
  isUnlocked?: (node: string) => boolean;
}>;

type MutableEntity = {
  type: EntityId;
  plantedAtTick: number;
  /** World ticks of growth needed at 1x speed (sampled at planting). 0 = never grows. */
  growthRequiredTicks: number;
  /** World ticks of growth accumulated. */
  progressTicks: number;
  mature: boolean;
  petals: number | null;
  size: number | null;
  
};


type MutableTile = { ground: GroundId; water: number; entity: MutableEntity | null };
type PumpkinGroup = Readonly<{ origin: Position; side: number; tiles: readonly Position[] }>;

/** Growth modifiers may produce fractional tick progress; this epsilon avoids floating-point boundary misses. */
const EPSILON = 1e-9;
/** [dx, dy] for North, East, South, West. North = y + 1, matching the drone's coordinates. */
const NEIGHBOR_OFFSETS = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

/**
 * Authoritative farm simulation: ground, water, entities, growth and inventory.
 * World time advances only through fixed world ticks; execution units are tracked separately for API accounting
 * and Power consumption. This class knows nothing about Python, wall-clock scheduling or rendering, and
 * reads unlocks only through the optional `isUnlocked` hook (for items that arrive over time).
 *
 * Random draws happen in a fixed order so tests can script them: on planting, growth time (only if the entity's
 * range is not a single value), then petals (sunflower) or size (cactus); on ripening a pumpkin, one death roll.
 */
export class FarmState {
  readonly bounds: FarmBounds;
  #tick = 0;
  #executionTick = 0;
 
  #resetVersion = 0;
  #powerTicks = 0;
  /** After harvesting a sunflower that was not the biggest, the next harvest pays no bonus either (wiki: Sunflowers). */
  #skipNextSunflowerBonus = false;
  readonly #tiles: MutableTile[];
  readonly #inventory: Record<ItemId, number>;
  readonly #maze: FarmMaze;
  readonly #incomeAnchorTicks: Partial<Record<ItemId, number>> = {};
  
  
  
  
  readonly #random: RandomSource;
  #isUnlocked: (node: string) => boolean;
  readonly #listeners = new Set<() => void>();
  #snapshot: FarmSnapshot;
  /** Computed on demand; dropped whenever a tile may have changed (every publish and every ripening). */
  #pumpkinCache: Map<number, PumpkinGroup> | null = null;
  #ticksSinceSnapshot = 0;
  readonly #renderState: FarmRenderState;

  constructor(bounds: FarmBounds, initialInventory: Inventory = {}, options: FarmOptions = {}) {
    assertValidBounds(bounds);
    this.bounds = bounds;
    this.#random = options.random ?? Math.random;
    this.#isUnlocked = options.isUnlocked ?? (() => false);
    // The farm starts covered in fully grown grass.
    this.#tiles = Array.from({ length: bounds.width * bounds.height }, () => ({
      ground: "grassland" as GroundId,
      water: 0,
      entity: { ...this.#newEntity("grass"), plantedAtTick: -GRASS_GROWTH_TICKS, mature: true, progressTicks: ENTITY_DEFINITIONS.grass.growth!.minTicks },
    }));
    this.#inventory = Object.fromEntries(ITEM_IDS.map(id => [id, 0])) as Record<ItemId, number>;
    for (const id of ITEM_IDS) this.#inventory[id] = initialInventory[id] ?? 0;
    this.#maze = new FarmMaze(bounds, this.#inventory, this.#random);
    this.#renderState = { alpha: 0 };
    
    this.#snapshot = this.#buildSnapshot();
  }

  /** Number of autonomous world ticks since the farm was created. */
  get tick(): number {
    return this.#tick;
  }

  /** Execution units consumed by Game API calls; independent from world ticks. */
  get executionTick(): number {
    return this.#executionTick;
  }

  /** Game time in seconds since the farm was created. */
  get seconds(): number {
    return this.#tick / WORLD_TICKS_PER_SECOND;
  }

  /** Incremented whenever clear() restores the farm, so clock owners can reset fractional time too. */
  get resetVersion(): number {
    return this.#resetVersion;
  }

  /** Game Core connects the research state here so that water and fertilizer start arriving once their node is unlocked. */
  connectUnlocks(isUnlocked: (node: string) => boolean): void {
    this.#isUnlocked = isUnlocked;
  }

  getSnapshot = (): FarmSnapshot => this.#snapshot;

  /** Stable mutable actor references for the Babylon render loop; never used as a React snapshot. */
  getRenderState = (): FarmRenderState => this.#renderState;

  setRenderInterpolationAlpha(alpha:number):void { this.#renderState.alpha=Math.max(0,Math.min(1,alpha)); }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  groundAt(position: Position): GroundId {
    return this.#tile(position).ground;
  }

  /** Water level of the ground, 0..1. */
  waterAt(position: Position): number {
    return this.#tile(position).water;
  }

  entityAt(position: Position): TileEntity | null {
    const tile = this.#tile(position);
    const mazeEntity=this.#maze.mazeEntityAt(position);
    if(mazeEntity) return {type:mazeEntity,plantedAtTick:this.#tick,mature:mazeEntity==="treasure",growthProgressTicks:0,growthRequiredTicks:0};
    return tile.entity ? this.#describe(tile.entity) : null;
  }
  canMoveAt(position: Position, direction: Direction): boolean { return this.#maze.canMove(position,direction); }
  measureTreasureAt(position: Position): Position | null { return this.#maze.measureTreasureAt(position); }

  canHarvestAt(position: Position): boolean {
    
    return this.entityAt(position)?.mature === true;
  }

  

  

  /** Restore a validated account inventory snapshot before the player enters the world. */
  restoreInventory(inventory: Inventory): void {
    for (const id of ITEM_IDS) {
      const value = inventory[id] ?? 0;
      this.#inventory[id] = Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
    }
    this.#publish();
  }

  itemCount(item: ItemId): number {
    return this.#inventory[item];
  }

  canAfford(cost: Inventory): boolean {
    return ITEM_IDS.every(id => this.#inventory[id] >= (cost[id] ?? 0));
  }

  /** Resets the farm world and both clocks while preserving all current inventory quantities. */
  #scarecrows: Position[] = [];
  #nQueensCompleted = false;
  #dinosaur: DinosaurHunt | null = null;

  /** Puts the Dinosaur Hat on `owner`, or takes it off. Only one Drone can wear it; returns false if another one does. */
  wearDinosaurHat(owner: object, position: Position, wear: boolean): boolean {
    const hunt = this.#dinosaur;
    if (hunt && hunt.owner !== owner) return !wear;
    if (wear && !hunt) {
      this.#dinosaur = new DinosaurHunt(owner, position, this.bounds, this.#random, () => {
        const cost = ENTITY_DEFINITIONS.apple.plantCost;
        if (!this.canAfford(cost)) return false;
        for (const id of ITEM_IDS) this.#inventory[id] -= cost[id] ?? 0;
        return true;
      });
      this.tillToSoilAt(position);
    } else if (!wear && hunt) {
      this.#inventory.bone += hunt.length ** 2;
      this.#dinosaur = null;
    }
    this.#publish();
    return true;
  }

  /** Dinosaur movement permanently converts visited tiles to soil without toggling soil back to grassland. */
  tillToSoilAt(position: Position): void {
    const tile = this.#tile(position);
    if (tile.ground === "soil") return;
    tile.ground = "soil";
    tile.entity = null;
    this.#publish();
  }

  dinosaurOf(owner: object): DinosaurHunt | null { return this.#dinosaur?.owner === owner ? this.#dinosaur : null; }
  /** Current Dinosaur Hat actor positions for rendering; this is not part of the persisted farm snapshot. */
  getDinosaurRenderState(): Readonly<{ tail: readonly Position[]; apple: Position | null }> {
    return this.#dinosaur
      ? { tail: this.#dinosaur.tail, apple: this.#dinosaur.apple }
      : { tail: [], apple: null };
  }
  dinosaurEntityAt(position: Position): "apple" | "dinosaur" | null { return this.#dinosaur?.entityAt(position) ?? null; }
  measureAppleAt(position: Position): Position | null { return this.#dinosaur?.measure(position) ?? null; }
  get scarecrows(): readonly Position[] { return this.#scarecrows; }
  get nQueensSolved(): boolean { return this.#nQueensCompleted || (this.bounds.width === this.bounds.height && isNQueensSolved(this.#scarecrows, this.bounds.width)); }

  /** The first call ignores `dronePosition` and picks a random tile. */
  placeScarecrow(dronePosition: Position): boolean {
    if (this.#nQueensCompleted && this.#scarecrows.length === 0) this.#nQueensCompleted = false;
    const tile: Position = this.#scarecrows.length === 0 ? firstScarecrowTile(this.bounds.width, this.#random) : [dronePosition[0], dronePosition[1]];
    if (this.#scarecrows.some(([x, y]) => x === tile[0] && y === tile[1])) return false;
    this.#scarecrows = [...this.#scarecrows, tile];
    if (this.bounds.width === this.bounds.height && isNQueensSolved(this.#scarecrows, this.bounds.width)) {
      this.#nQueensCompleted = true;
      // N-Queen completion is a farm reward: collect every currently mature crop,
      // then remove the scarecrows so their puzzle markers disappear from the board.
      for (let y = 0; y < this.bounds.height; y += 1) {
        for (let x = 0; x < this.bounds.width; x += 1) {
          const position: Position = [x, y];
          if (this.#tile(position).entity?.mature) this.harvestAt(position);
        }
      }
      this.#scarecrows = [];
    }
    this.#publish();
    return true;
  }

  clear(): void {
    this.#scarecrows = [];
    this.#nQueensCompleted = false;
    this.#dinosaur = null;
    this.#resetVersion += 1;
    this.#tick = 0;
    this.#executionTick = 0;
 
    this.#powerTicks = 0;
    this.#skipNextSunflowerBonus = false;
    for (const key of Object.keys(this.#incomeAnchorTicks) as ItemId[]) delete this.#incomeAnchorTicks[key];
    
    
    this.#maze.clear();
    
    
    for (const tile of this.#tiles) {
      tile.ground = "grassland";
      tile.water = 0;
      tile.entity = { ...this.#newEntity("grass"), plantedAtTick: -GRASS_GROWTH_TICKS, mature: true, progressTicks: ENTITY_DEFINITIONS.grass.growth!.minTicks };
    }
    this.#publish();
  }

  /** Advances autonomous world simulation by a number of fixed 50 ms ticks. */
  advance(ticks: number): void {
    if (!Number.isInteger(ticks) || ticks < 0) throw new RangeError(`Cannot advance the farm by ${ticks} world ticks.`);
    if (ticks === 0) return;
    for (let remaining = ticks; remaining > 0; remaining -= 1) this.#step();
    this.#publish();
  }

  /** Real-time clock path: keep deterministic 20 TPS simulation, but publish UI snapshots only 5 times per second. */
  advanceRealtimeTick(): void {
    this.#step();
    this.#ticksSinceSnapshot += 1;
    if (this.#ticksSinceSnapshot >= 4) this.#publish();
  }

  /**
   * Charges API execution units without advancing world time.
   * Power is consumed by execution activity, not by the autonomous world clock.
   */
  /**
   * When enabled, timed actions finish on a world tick instead of when their animation ends,
   * so Drones resume in a fixed order: earlier due tick first, then commit order.
   */
  actionTiming = false;
  #actionWaiters: { due: number; done: () => void }[] = [];

  waitWorldTicks(ticks: number, signal: AbortSignal): Promise<void> {
    if (!this.actionTiming || signal.aborted) return Promise.resolve();
    return new Promise(resolve => {
      const waiter = { due: this.#tick + ticks, done: () => { signal.removeEventListener("abort", stop); resolve(); } };
      const stop = () => { this.#actionWaiters = this.#actionWaiters.filter(other => other !== waiter); resolve(); };
      signal.addEventListener("abort", stop, { once: true });
      this.#actionWaiters.push(waiter);
    });
  }

  #releaseActions(): void {
    const due = this.#actionWaiters.filter(waiter => waiter.due <= this.#tick);
    if (due.length === 0) return;
    this.#actionWaiters = this.#actionWaiters.filter(waiter => waiter.due > this.#tick);
    due.sort((a, b) => a.due - b.due).forEach(waiter => waiter.done());
  }

  chargeExecutionTicks(ticks: number): void {
    if (!Number.isInteger(ticks) || ticks < 0) throw new RangeError(`Cannot charge ${ticks} execution ticks.`);
    if (ticks === 0) return;
    this.#executionTick += ticks;
    if (this.#inventory.power > 0) this.#burnPower(ticks);
    this.#publish();
  }

  harvestAt(position: Position): HarvestResult {
    const tile = this.#tile(position);
    const activeMaze=this.#maze.snapshot();
    const mazeGold=this.#maze.harvestTreasureAt(position);
    if(mazeGold!==null){this.#restoreMazeTiles(activeMaze);this.#publish();return {harvested:true,entity:"treasure",gained:{gold:mazeGold},destroyed:false,cleared:[]};}
    if(this.#maze.harvestWrongMazeTileAt(position)){this.#restoreMazeTiles(activeMaze);this.#publish();return {harvested:true,entity:"hedge",gained:{},destroyed:true,cleared:[]};}
    
    
    const entity = tile.entity;
    if (!entity || !entity.mature || ENTITY_DEFINITIONS[entity.type].behavior === "special") return { harvested: false };
    const definition = ENTITY_DEFINITIONS[entity.type];
    switch (definition.behavior) {
      case "pumpkin": {
        const group = this.#pumpkinGroups().get(this.#indexOf(position))!;
        return this.#finishHarvest("pumpkin", { pumpkin: giantPumpkinYield(group.side) }, group.tiles, false);
      }
      case "cactus": {
        const chain = this.#cactusChain(position);
        return this.#finishHarvest("cactus", { cactus: chain.length ** 2 }, chain, false);
      }
      case "sunflower":
        return this.#finishHarvest("sunflower", { power: definition.baseYield * (this.#sunflowerBonus(entity) ? SUNFLOWER_BONUS_MULTIPLIER : 1) }, [position], false);
      default:
        return this.#finishHarvest(entity.type, { [definition.harvestItem!]: definition.baseYield }, [position], false);
    }
  }

  plantAt(position: Position, entity: EntityId): PlantResult {
    const tile = this.#tile(position);
    if (this.#maze.mazeEntityAt(position)) return { planted: false, reason: "occupied" };
    const definition = ENTITY_DEFINITIONS[entity];
    if (!definition.plantable) return { planted: false, reason: "unsupported" };
    if (!definition.grounds.includes(tile.ground)) return { planted: false, reason: "wrong-ground" };
    if (!this.canAfford(definition.plantCost)) return { planted: false, reason: "cannot-afford" };
    
    for (const id of ITEM_IDS) this.#inventory[id] -= definition.plantCost[id] ?? 0;
    tile.entity = this.#newEntity(entity);
    this.#publish();
    return { planted: true };
  }

  /** Toggles grassland <-> soil. Tilling clears whatever was growing on the tile. */
  tillAt(position: Position): GroundId {
    const tile = this.#tile(position);
    tile.ground = tile.ground === "grassland" ? "soil" : tile.ground === "soil" ? "grassland" : "soil";
    tile.entity = null;
    this.#regrow(tile);
    this.#publish();
    return tile.ground;
  }

  puddleAt(position: Position): GroundId {
    const tile=this.#tile(position); tile.ground=tile.ground==="water"?"grassland":"water"; tile.entity=null;
    this.#regrow(tile); this.#publish(); return tile.ground;
  }

  /**
   * use_item on the tile: water adds 0.25 per tank (capped at 1); fertilizer removes 40 world ticks of remaining grow time per unit.
   * Returns false, changing nothing, when the item cannot be used here or is not in stock.
   */
  useItemAt(position: Position, item: ItemId, count: number): boolean {
    if (!Number.isInteger(count) || count < 1) throw new RangeError(`Cannot use an item ${count} times.`);
    const tile = this.#tile(position);
    if (this.#inventory[item] < count) return false;
    if (item === "weird-substance") {
      if(this.#maze.reuseMazeAt(position,count)){this.#publish();return true;}
      if(!this.#maze.createMazeAt(position,count,tile.entity?.type==="bush"))return false;
      const maze=this.#maze.snapshot();
      if(maze){
        for(const cell of maze.cells){
          const covered=this.#tile(cell.position);
          covered.entity=null;
          covered.ground="grassland";
          covered.water=0;
          
        }
      }
      this.#publish();return true;
    }
    if (item === "water") {
      tile.water = Math.min(MAX_WATER, tile.water + WATER_PER_TANK * count);
    } else if (item === "fertilizer") {
      const entity = tile.entity;
      if (!entity || entity.mature || entity.growthRequiredTicks === 0) return false;
      entity.progressTicks += FERTILIZER_TICKS * count;
      if (entity.progressTicks >= entity.growthRequiredTicks - EPSILON) this.#ripen(tile);
    } else {
      return false;
    }
    this.#inventory[item] -= count;
    this.#publish();
    return true;
  }

  /** measure(): petals of a sunflower, size of a cactus, the giant-pumpkin number of a pumpkin; null for everything else. */
  measureAt(position: Position): number | null {
    const entity = this.#tile(position).entity;
    if (!entity) return null;
    if (entity.type === "sunflower") return entity.petals;
    if (entity.type === "cactus") return entity.size;
    if (entity.type === "pumpkin") {
      const group = this.#pumpkinGroups().get(this.#indexOf(position));
      return group ? this.#indexOf(group.origin) + 1 : this.#indexOf(position) + 1;
    }
    return null;
  }

  /** Side length of the giant pumpkin covering this tile; 1 when it is not part of one. */
  pumpkinSideAt(position: Position): number {
    return this.#pumpkinGroups().get(this.#indexOf(position))?.side ?? 1;
  }

  /** swap(): exchanges the entities of two tiles. Only cacti (and empty tiles) can be swapped; a cactus must land on soil. */
  swapAt(first: Position, second: Position): boolean {
    const a = this.#tile(first);
    const b = this.#tile(second);
    const swappable = (entity: MutableEntity | null) => entity === null || entity.type === "cactus";
    if (!swappable(a.entity) || !swappable(b.entity)) return false;
    if (a.entity && !ENTITY_DEFINITIONS.cactus.grounds.includes(b.ground)) return false;
    if (b.entity && !ENTITY_DEFINITIONS.cactus.grounds.includes(a.ground)) return false;
    [a.entity, b.entity] = [b.entity, a.entity];
    this.#publish();
    return true;
  }

  // ---- growth ---------------------------------------------------------------------------------------------

  #step(): void {
    this.#tick += 1;
    this.#releaseActions();
    this.#receiveIncome();
    this.#tiles.forEach((tile, index) => {
      const entity = tile.entity;
      if (entity && !entity.mature && entity.growthRequiredTicks > 0) {
        entity.progressTicks += (1 + WATER_GROWTH_BONUS * tile.water) / this.#slowdown(index, entity);
        if (entity.progressTicks >= entity.growthRequiredTicks - EPSILON) this.#ripen(tile);
      }
      tile.water *= WATER_DECAY_FACTOR_PER_TICK;
    });
    
    
  }

  /** One unit of power lasts 6000 execution units (30 successful 200-unit actions). */
  #burnPower(ticks: number): void {
    this.#powerTicks += ticks;
    while (this.#powerTicks >= TICKS_PER_POWER && this.#inventory.power > 0) {
      this.#inventory.power -= 1;
      this.#powerTicks -= TICKS_PER_POWER;
    }
    if (this.#inventory.power === 0) this.#powerTicks = 0;
  }

  #receiveIncome(): void {
    for (const income of PASSIVE_INCOME) {
      if (!this.#isUnlocked(income.unlockNode)) {
        this.#incomeAnchorTicks[income.item] = this.#tick; // the clock starts when the node is unlocked
        continue;
      }
      let anchor = this.#incomeAnchorTicks[income.item] ?? 0;
      while (this.#tick - anchor >= income.intervalTicks) {
        this.#inventory[income.item] += income.amount;
        anchor += income.intervalTicks;
      }
      this.#incomeAnchorTicks[income.item] = anchor;
    }
  }

  /** Trees: growth time doubles for each tree directly north, east, south or west (no wrap-around). */
  #slowdown(index: number, entity: MutableEntity): number {
    if (entity.type !== "tree") return 1;
    const x = index % this.bounds.width;
    const y = Math.floor(index / this.bounds.width);
    let neighbors = 0;
    for (const [dx, dy] of NEIGHBOR_OFFSETS) if (this.#entityAtXY(x + dx, y + dy)?.type === "tree") neighbors += 1;
    return TREE_NEIGHBOR_SLOWDOWN ** neighbors;
  }

  #ripen(tile: MutableTile): void {
    this.#pumpkinCache = null;
    const entity = tile.entity!;
    entity.mature = true;
    entity.progressTicks = entity.growthRequiredTicks;
    // About 1 in 5 pumpkins dies when it finishes growing and leaves a dead pumpkin behind.
    if (entity.type === "pumpkin" && this.#random() < PUMPKIN_DEATH_CHANCE) {
      tile.entity = { ...entity, type: "dead-pumpkin", growthRequiredTicks: 0, progressTicks: 0, mature: false };
    }
  }

  #newEntity(type: EntityId): MutableEntity {
    const { growth } = ENTITY_DEFINITIONS[type];
    const growthRequiredTicks = !growth ? 0 : growth.minTicks === growth.maxTicks ? growth.minTicks : randomBetween(this.#random, growth.minTicks, growth.maxTicks);
    const petals = type === "sunflower" ? randomInteger(this.#random, SUNFLOWER_PETALS.min, SUNFLOWER_PETALS.max) : null;
    const size = type === "cactus" ? randomInteger(this.#random, CACTUS_SIZES.min, CACTUS_SIZES.max) : null;
    return { type, plantedAtTick: this.#tick, growthRequiredTicks, progressTicks: 0, mature: false, petals, size,  };
  }

  // ---- harvesting rules -----------------------------------------------------------------------------------

  #finishHarvest(entity: EntityId, gained: Inventory, tiles: readonly Position[], destroyed: boolean): HarvestResult {
    const paid = destroyed ? {} : gained;
    const boost = tiles.reduce((sum, tile) => sum + yieldMultiplier(this.#scarecrows, tile), 0) / (tiles.length || 1);
    for (const id of ITEM_IDS) this.#inventory[id] += id === "gold" ? paid[id] ?? 0 : Math.round((paid[id] ?? 0) * boost);
    for (const position of tiles) {
      const tile = this.#tile(position);
      tile.entity = null;
      this.#regrow(tile);
    }
    this.#publish();
    return { harvested: true, entity, gained: paid, destroyed, cleared: tiles };
  }

  /**
   * 8x Power for the sunflower with the most petals when at least 10 sunflowers are on the farm. Harvesting one that is not
   * the biggest also costs the bonus of the next harvest. Must be called before the sunflower is removed.
   */
  #sunflowerBonus(harvested: MutableEntity): boolean {
    const flowers = this.#tiles.map(tile => tile.entity).filter((entity): entity is MutableEntity => entity?.type === "sunflower");
    if (flowers.length < SUNFLOWER_BONUS_MIN_FLOWERS) return false;
    const biggest = harvested.petals === Math.max(...flowers.map(flower => flower.petals!));
    if (!biggest) {
      this.#skipNextSunflowerBonus = true;
      return false;
    }
    const bonus = !this.#skipNextSunflowerBonus;
    this.#skipNextSunflowerBonus = false;
    return bonus;
  }

  /**
   * Pumpkins that are fully grown (and alive) merge into square giant pumpkins. Squares are formed greedily, largest first,
   * scanning rows from y = 0 and x = 0; whatever is left over stays a lone pumpkin. Keyed by tile index.
   */
  #pumpkinGroups(): Map<number, PumpkinGroup> {
    if (this.#pumpkinCache) return this.#pumpkinCache;
    const { width, height } = this.bounds;
    const ripe = (x: number, y: number) => {
      const entity = this.#entityAtXY(x, y);
      return entity?.type === "pumpkin" && entity.mature;
    };
    const groups = new Map<number, PumpkinGroup>();
    const free = (x: number, y: number) => ripe(x, y) && !groups.has(y * width + x);
    const claim = (x: number, y: number, side: number) => {
      const tiles: Position[] = [];
      for (let dy = 0; dy < side; dy += 1) for (let dx = 0; dx < side; dx += 1) tiles.push([x + dx, y + dy]);
      const group: PumpkinGroup = { origin: [x, y], side, tiles };
      for (const [tx, ty] of tiles) groups.set(ty * width + tx, group);
    };
    for (let side = Math.min(width, height); side >= 1; side -= 1) {
      for (let y = 0; y + side <= height; y += 1) {
        for (let x = 0; x + side <= width; x += 1) {
          let whole = true;
          for (let dy = 0; whole && dy < side; dy += 1) for (let dx = 0; whole && dx < side; dx += 1) whole = free(x + dx, y + dy);
          if (whole) claim(x, y, side);
        }
      }
    }
    this.#pumpkinCache = groups;
    return groups;
  }

  /** A cactus is sorted when its fully grown N/E neighbours are >= and its fully grown S/W neighbours are <= (no wrap-around). */
  #cactusSorted(x: number, y: number): boolean {
    const cactus = this.#entityAtXY(x, y);
    if (cactus?.type !== "cactus" || !cactus.mature) return false;
    return NEIGHBOR_OFFSETS.every(([dx, dy], direction) => {
      const neighbor = this.#entityAtXY(x + dx, y + dy);
      if (neighbor?.type !== "cactus") return true;
      if (!neighbor.mature) return false;
      return direction <= 1 ? neighbor.size! >= cactus.size! : neighbor.size! <= cactus.size!;
    });
  }

  /** The harvested cactus plus, recursively, its neighbours whenever it and all of them are sorted. */
  #cactusChain(start: Position): Position[] {
    const chain: Position[] = [start];
    const seen = new Set([this.#indexOf(start)]);
    for (let next = 0; next < chain.length; next += 1) {
      const [x, y] = chain[next];
      if (!this.#cactusSorted(x, y)) continue;
      const neighbors = NEIGHBOR_OFFSETS.map(([dx, dy]) => [x + dx, y + dy] as const).filter(([nx, ny]) => this.#entityAtXY(nx, ny)?.type === "cactus");
      if (!neighbors.every(([nx, ny]) => this.#cactusSorted(nx, ny))) continue;
      for (const [nx, ny] of neighbors) {
        if (!seen.has(ny * this.bounds.width + nx)) {
          seen.add(ny * this.bounds.width + nx);
          chain.push([nx, ny]);
        }
      }
    }
    return chain;
  }

  // ---- helpers --------------------------------------------------------------------------------------------

  #restoreMazeTiles(maze: MazeSnapshot | null): void {
    if(!maze)return;
    for(const cell of maze.cells){const tile=this.#tile(cell.position);tile.entity=null;tile.ground="grassland";tile.water=0;this.#regrow(tile);}
  }

  /** Empty grassland sprouts new, still growing grass. */
  #regrow(tile: MutableTile): void {
    if (tile.ground === "grassland" && tile.entity === null) tile.entity = this.#newEntity("grass");
  }

  #describe(entity: MutableEntity): TileEntity {
    return {
      type: entity.type,
      plantedAtTick: entity.plantedAtTick,
      mature: entity.mature,
      growthProgressTicks: entity.progressTicks,
      growthRequiredTicks: entity.growthRequiredTicks,
      ...(entity.petals !== null ? { petals: entity.petals } : {}),
      ...(entity.size !== null ? { size: entity.size } : {}),
    };
  }

  #entityAtXY(x: number, y: number): MutableEntity | null {
    return isInsideFarm(x, y, this.bounds) ? this.#tiles[y * this.bounds.width + x].entity : null;
  }

  

  

  

  

  

  

  

  #indexOf(position: Position): number {
    return position[1] * this.bounds.width + position[0];
  }

  #tile(position: Position): MutableTile {
    if (!isInsideFarm(position[0], position[1], this.bounds)) {
      throw new RangeError(`Tile ${formatPosition(position)} is outside the farm.`);
    }
    return this.#tiles[this.#indexOf(position)];
  }

  #buildSnapshot(): FarmSnapshot {
    return {
      tick: this.#tick,
      seconds: this.#tick / WORLD_TICKS_PER_SECOND,
      bounds: this.bounds,
      tiles: this.#tiles.map((tile,index) => {
        const position: Position = [index % this.bounds.width, Math.floor(index / this.bounds.width)];
        const treasure = this.#maze.mazeEntityAt(position) === "treasure";
        return { ground: tile.ground, water: tile.water,
          entity: treasure ? { type: "treasure" as EntityId, plantedAtTick: this.#tick, mature: true, growthProgressTicks: 0, growthRequiredTicks: 0 }
            : tile.entity ? this.#describe(tile.entity) : null };
      }),
      inventory: this.#inventorySnapshot(),
      
      
      maze: this.#maze.snapshot(),
      scarecrows: this.#scarecrows,
    };
  }

  /** Same object while the amounts are unchanged, so React effects and memoised views only react to real changes. */
  #inventorySnapshot(): Readonly<Record<ItemId, number>> {
    const previous = this.#snapshot?.inventory;
    return previous && ITEM_IDS.every(id => previous[id] === this.#inventory[id]) ? previous : { ...this.#inventory };
  }

  #publish(): void {
    this.#pumpkinCache = null;
    this.#ticksSinceSnapshot = 0;
    this.#snapshot = this.#buildSnapshot();
    this.#listeners.forEach(listener => listener());
  }
}
