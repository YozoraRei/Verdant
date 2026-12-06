import { DIRECTIONS, wrappedStep, type Direction } from "../drone/drone-state.ts";
import { ENTITY_DEFINITIONS, ENTITY_IDS, GROUND_IDS, isEntityId, isGroundId, type EntityId } from "../farm/farm-entities.ts";
import { ITEM_IDS, ITEM_UNLOCK_NODES, isItemId, type Inventory, type ItemId } from "../farm/items.ts";
import { tfwrName } from "../farm/naming.ts";
import { ACTION_TICKS, MINIMAL_TICKS } from "../farm/ticks.ts";
import { RESEARCH_NODES } from "../progression/research-tree.ts";
import { GameApiRegistry } from "./registry.ts";
import { GameApiError, type ApiParam, type ApiValue, type GameApiDefinition, type ParamType } from "./api-types.ts";

const research = (node: string) => ({ kind: "research", node }) as const;
const DIRECTION_PARAM: ApiParam = { name: "direction", type: "direction", description: "North, East, South or West." };
const OPTIONAL_DIRECTION_PARAM: ApiParam = {
  name: "direction", type: "direction", optional: true, defaultText: "None",
  description: "North, East, South or West. Leave it out to use the tile under the drone.",
};
const ENTITY_PARAM: ApiParam = { name: "entity", type: "entity", description: "A plant such as carrot, sunflower or flower.red." };
const BUILDING_PARAM: ApiParam = { name: "building", type: "building", description: "beehive, barn or henhouse." };
const ANIMAL_PARAM: ApiParam = { name: "animal", type: "animal", description: "cow, sheep, pig, chicken or duck." };
const ITEM_PARAM: ApiParam = { name: "item", type: "item", description: "An item such as Items.Hay." };
const COUNT_PARAM: ApiParam = { name: "n", type: "integer", optional: true, defaultText: "1", description: "How many times to use the item (at least 1)." };
const THING_PARAM: ApiParam = { name: "thing", type: "thing", description: "A plant, ground, item or unlock constant." };

const UNLOCK_IDS = RESEARCH_NODES.map(node => node.id);
const isUnlockId = (value: unknown): boolean => typeof value === "string" && UNLOCK_IDS.includes(value);
const namespaceOf = (ids: readonly string[]) => Object.fromEntries(ids.map(id => [tfwrName(id), id]));

/** Validators and the wording used in "expected ..." errors, per parameter type. */
export const PARAM_TYPES: Readonly<Record<ParamType, Readonly<{ isValid: (value: unknown) => boolean; expected: string }>>> = {
  direction: { isValid: value => typeof value === "string" && (DIRECTIONS as readonly string[]).includes(value), expected: "North, East, South, or West" },
  entity: { isValid: isEntityId, expected: ENTITY_IDS.filter(id => ENTITY_DEFINITIONS[id].plantable).map(id => id.startsWith("flower-") ? `flower.${id.slice(7)}` : id).join(", ") },
  building: { isValid: value => ["beehive","barn","henhouse"].includes(String(value)), expected: "beehive, barn or henhouse" },
  animal: { isValid: value => ["cow","sheep","pig","chicken","duck"].includes(String(value)), expected: "cow, sheep, pig, chicken or duck" },
  item: { isValid: isItemId, expected: "an item such as Items.Hay" },
  integer: { isValid: value => typeof value === "number" && Number.isInteger(value) && value >= 1, expected: "a whole number of at least 1" },
  thing: {
    isValid: value => isEntityId(value) || isGroundId(value) || isItemId(value) || isUnlockId(value),
    expected: "a plant, ground, item or unlock constant",
  },
};

const unsupported = (message: string): never => { throw new GameApiError("unsupported", message); };
const costDictionary = (cost: Inventory): ApiValue =>
  Object.fromEntries(ITEM_IDS.filter(id => (cost[id] ?? 0) > 0).map(id => [id, cost[id]!]));

/**
 * Game API: the verified TFWR function set that Verdant simulates (names, parameters, return values and tick costs from
 * the TFWR wiki "Tooltips Code" page). Queries cost 1 tick, except the free timing queries; actions cost 200 ticks when
 * they succeed and 1 tick when they fail. Unlock gating follows the research tree where the wiki says so.
 */
const DEFINITIONS: readonly GameApiDefinition[] = [
  // ---- Core ----
  {
    name: "clear", group: "core", kind: "system", unlock: { kind: "always" }, ticks: 0, returns: "None",
    summary: "Reset all plots, beehives, bees, drone position, world time and execution tick counters while preserving current inventory quantities.",
    params: [],
    handler: ({ drone, farm, resetRunTicks }) => {
      drone.reset();
      farm.clear();
      resetRunTicks?.();
      return { value: null };
    },
  },
  {
    name: "move", group: "core", kind: "action", unlock: research("Expand"), ticks: ACTION_TICKS, returns: "bool",
    summary: "Move the drone one tile. Crossing an edge wraps to the opposite side. Returns True if the drone moved.",
    params: [DIRECTION_PARAM],
    handler: ({ drone, farm }, [direction]) => {
      if (!farm.canMoveAt(drone.position,direction as Direction)) return { value:false,ticks:MINIMAL_TICKS };
      const result = drone.tryMove(direction as Direction);
      return { value: true, effect: { kind: "move", to: result.to, wrapped: result.wrapped } };
    },
  },
  {
    name: "can_move", group: "core", kind: "query", unlock: research("Expand"), ticks: MINIMAL_TICKS, returns: "bool",
    summary: "True if the drone can move in that direction. The farm wraps around and has no obstacles yet, so this is always True.",
    params: [DIRECTION_PARAM],
    handler: ({drone,farm},[direction]) => ({value:farm.canMoveAt(drone.position,direction as Direction)}),
  },
  {
    name: "get_world_size", group: "core", kind: "query", unlock: research("Expand"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "The width (and height) of the farm in tiles.", params: [],
    handler: ({ bounds }) => ({ value: bounds.width }),
  },
  {
    name: "get_pos_x", group: "core", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "The drone's current X tile coordinate. It grows towards the East.", params: [],
    handler: ({ drone }) => ({ value: drone.position[0] }),
  },
  {
    name: "get_pos_y", group: "core", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "The drone's current Y tile coordinate. It grows towards the North.", params: [],
    handler: ({ drone }) => ({ value: drone.position[1] }),
  },
  // ---- Farming ----
  {
    name: "can_harvest", group: "farming", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "bool",
    summary: "True when the tile under the drone holds a fully grown entity. Always False for a dead pumpkin.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.canHarvestAt(drone.position) }),
  },
  {
    name: "harvest", group: "farming", kind: "action", unlock: research("Grass"), ticks: ACTION_TICKS, returns: "bool",
    summary: "Harvest the entity under the drone. A fully grown entity pays its yield; anything else is destroyed for nothing. Returns True if an entity was removed. Takes 200 ticks if one was removed, 1 otherwise.",
    params: [],
    handler: ({ drone, farm }) => {
      const result = farm.harvestAt(drone.position);
      if (!result.harvested) return { value: false, ticks: MINIMAL_TICKS };
      return { value: true, effect: { kind: "harvest", at: drone.position, entity: result.entity, success: true } };
    },
  },
  {
    name: "plant", group: "farming", kind: "action", unlock: research("Plant"), ticks: ACTION_TICKS, returns: "bool",
    summary: "Pay the entity's cost and replace whatever is on the tile under the drone. The previous plant or beehive is removed even if it has not been harvested. Returns False if you cannot afford it or the ground is wrong. Takes 200 ticks on success, 1 otherwise.",
    params: [ENTITY_PARAM],
    validate: ({ requireEntityUnlocked }, [entity]) => {
      const definition = ENTITY_DEFINITIONS[entity as EntityId];
      if (!definition.plantable) unsupported(`${definition.id} cannot be planted: it is not a plant that Verdant simulates (dead pumpkins, maze parts and dinosaur parts appear through other game mechanics).`);
      requireEntityUnlocked(entity as EntityId);
    },
    handler: ({ drone, farm }, [entity]) => {
      const result = farm.plantAt(drone.position, entity as EntityId);
      if (!result.planted) return { value: false, ticks: MINIMAL_TICKS };
      return { value: true, effect: { kind: "plant", at: drone.position, entity: entity as EntityId, success: true } };
    },
  },
  {
    name: "build", group: "farming", kind: "action", unlock: research("Plant"), ticks: ACTION_TICKS, returns: "bool",
    summary: "Build a beehive on the tile under the drone, replacing whatever was there (including an existing plant or beehive). A new hive starts with one bee and can hold up to three bees and five honey.",
    params: [BUILDING_PARAM],
    validate: (_context,[building])=>{if(!["beehive","barn","henhouse"].includes(String(building)))unsupported("Unsupported building.");},
    handler: ({drone,farm},[building])=>{const ok=building==="beehive"?farm.buildBeehiveAt(drone.position):farm.buildAt(drone.position,building as "barn"|"henhouse");return ok?{value:true}:{value:false,ticks:MINIMAL_TICKS};},
  },
  {
    name: "till", group: "farming", kind: "action", unlock: research("Carrots"), ticks: ACTION_TICKS, returns: "None",
    summary: "Toggle the tile under the drone between Grounds.Grassland and Grounds.Soil. Tilling removes whatever was growing there.",
    params: [],
    handler: ({ drone, farm }) => {
      const ground = farm.tillAt(drone.position);
      return { value: null, effect: { kind: "till", at: drone.position, ground } };
    },
  },
  {
    name: "puddle", group: "farming", kind: "action", unlock: research("Carrots"), ticks: ACTION_TICKS, returns: "None",
    summary: "Grassland/Soil -> Water; Water -> Grassland on the current tile.", params: [],
    handler: ({drone,farm})=>({value:null,effect:{kind:"till",at:drone.position,ground:farm.puddleAt(drone.position)}}),
  },
  {
    name: "get_entity_type", group: "farming", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "str | None",
    summary: "The plant or entity under the drone (for example carrot or sunflower), or None if the tile is empty.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.entityAt(drone.position)?.type ?? null }),
  },
  {
    name: "get_ground_type", group: "farming", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "str",
    summary: "The ground under the drone: Grounds.Grassland or Grounds.Soil.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.groundAt(drone.position) }),
  },
  {
    name: "get_water", group: "farming", kind: "query", unlock: research("Watering"), ticks: MINIMAL_TICKS, returns: "float",
    summary: "The water level of the ground under the drone, between 0 and 1. Plants grow 1x as fast at 0 and 5x as fast at 1.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.waterAt(drone.position) }),
  },
  {
    name: "use_item", group: "farming", kind: "action", unlock: research("Plant"), ticks: ACTION_TICKS, returns: "bool",
    summary: "Use an item n times on the tile under the drone. Items.Water waters the ground (+0.25 per tank); Items.Fertilizer removes 2 s of the plant's remaining grow time. Returns True if the item was used. Takes 200 ticks on success, 1 otherwise.",
    params: [ITEM_PARAM, COUNT_PARAM],
    validate: ({ isNodeUnlocked }, [item]) => {
      
      const node = ITEM_UNLOCK_NODES[item as ItemId];
      if (node !== null && !isNodeUnlocked(node)) throw new GameApiError("locked", `Items.${tfwrName(item as string)} cannot be used yet. Research "${node}" to unlock it.`);
    },
    handler: ({ drone, farm }, [item, count]) => {
      const used = farm.useItemAt(drone.position, item as ItemId, Number(count ?? 1));
      return used ? { value: true } : { value: false, ticks: MINIMAL_TICKS };
    },
  },
  // ---- Measurement ----
  {
    name: "measure", group: "farming", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "int | None",
    summary: "Measure the entity under the drone (or the neighbour in `direction`): the petals of a sunflower, the size of a cactus, the number shared by the pumpkins of one giant pumpkin. None for everything else.",
    params: [OPTIONAL_DIRECTION_PARAM],
    handler: ({ drone, farm, bounds }, [direction]) => {
      const target = direction === null ? drone.position : wrappedStep(drone.position, direction as Direction, bounds).to;
      return { value: farm.measureAt(target) };
    },
  },
  {
    name: "swap", group: "farming", kind: "action", unlock: research("Cactus"), ticks: ACTION_TICKS, returns: "bool",
    summary: "Swap the entity under the drone with the one next to it in `direction`. Only cacti (and empty soil) can be swapped. Returns True on success. Takes 200 ticks on success, 1 otherwise.",
    params: [DIRECTION_PARAM],
    handler: ({ drone, farm, bounds }, [direction]) => {
      const neighbor = wrappedStep(drone.position, direction as Direction, bounds).to;
      return farm.swapAt(drone.position, neighbor) ? { value: true } : { value: false, ticks: MINIMAL_TICKS };
    },
  },
  // ---- Inventory, unlocks and costs ----
  {
    name:"add_animal",group:"farming",kind:"action",unlock:research("Plant"),ticks:ACTION_TICKS,returns:"bool",
    summary:"Add an animal to a compatible Barn or Henhouse if capacity permits.",params:[ANIMAL_PARAM],
    handler:({drone,farm},[animal])=>farm.addAnimalAt(drone.position,animal as "cow"|"sheep"|"pig"|"chicken"|"duck")?{value:true}:{value:false,ticks:MINIMAL_TICKS},
  },
  {
    name:"feed",group:"farming",kind:"action",unlock:research("Plant"),ticks:ACTION_TICKS,returns:"bool",
    summary:"Feed one hungry animal in the building under the drone using its required crop.",params:[],
    handler:({drone,farm})=>farm.feedAt(drone.position)?{value:true}:{value:false,ticks:MINIMAL_TICKS},
  },
  {
    name:"slaughter",group:"farming",kind:"action",unlock:research("Plant"),ticks:ACTION_TICKS,returns:"bool",
    summary:"Slaughter one animal of the requested type and store its meat.",params:[ANIMAL_PARAM],
    handler:({drone,farm},[animal])=>farm.slaughterAt(drone.position,animal as "cow"|"sheep"|"pig"|"chicken"|"duck")?{value:true}:{value:false,ticks:MINIMAL_TICKS},
  },
  {
    name:"breed",group:"farming",kind:"action",unlock:research("Plant"),ticks:ACTION_TICKS,returns:"bool",
    summary:"Breed an eligible same-species pair in the building. Costs one Wood and applies cooldown.",params:[],
    handler:({drone,farm})=>farm.breedAt(drone.position)?{value:true}:{value:false,ticks:MINIMAL_TICKS},
  },
  {
    name: "num_items", group: "advanced", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "How many of an item you currently hold.", params: [ITEM_PARAM],
    handler: ({ farm }, [item]) => ({ value: farm.itemCount(item as ItemId) }),
  },
  {
    name: "num_unlocked", group: "advanced", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "1 if an unlock, entity, ground or item is unlocked, 0 otherwise. Upgrade levels do not exist in Verdant yet.", params: [THING_PARAM],
    handler: ({ isNodeUnlocked }, [thing]) => {
      const t = thing as string;
      const node: string | null = isUnlockId(t) ? t
        : isEntityId(t) ? ENTITY_DEFINITIONS[t].unlockNode
        : isGroundId(t) ? (t === "soil" ? "Carrots" : t === "water" ? "Watering" : null)
        : ITEM_UNLOCK_NODES[t as ItemId];
      return { value: node === null || isNodeUnlocked(node) ? 1 : 0 };
    },
  },
  {
    name: "get_cost", group: "advanced", kind: "query", unlock: research("Costs"), ticks: MINIMAL_TICKS, returns: "dict",
    summary: "The cost of planting an entity as a dict of items and amounts. Unlock costs are not charged in Verdant yet.", params: [THING_PARAM],
    validate: (_context, [thing]) => {
      if (!isEntityId(thing)) unsupported("get_cost() only supports entities for now; Verdant does not charge unlock costs yet.");
    },
    handler: (_context, [thing]) => ({ value: costDictionary(ENTITY_DEFINITIONS[thing as EntityId].plantCost) }),
  },
  // ---- Time ----
  {
    name: "get_tick_count", group: "advanced", kind: "query", unlock: research("Timing"), ticks: 0, returns: "int",
    summary: "The number of ticks executed since this Run started. Free.", params: [],
    handler: ({ runTicks }) => ({ value: runTicks() }),
  },
  {
    name: "get_time", group: "advanced", kind: "query", unlock: research("Timing"), ticks: 0, returns: "float",
    summary: "Game time in seconds. Free.", params: [],
    handler: ({ farm }) => ({ value: farm.seconds }),
  },
];

/** Builds the registry shipped with the game. Add a new API by appending one definition above. */
export function createDefaultRegistry(): GameApiRegistry {
  const registry = new GameApiRegistry();
  DEFINITIONS.forEach(definition => registry.register(definition));
  registry
    .registerConstant("North", "up")
    .registerConstant("East", "right")
    .registerConstant("South", "down")
    .registerConstant("West", "left")
    .registerNamespace("flower", { red: "flower-red", blue: "flower-blue", yellow: "flower-yellow" })
    .registerConstant("beehive", "beehive")
    .registerConstant("grass", "grass")
    .registerConstant("bush", "bush")
    .registerConstant("carrot", "carrot")
    .registerConstant("wheat", "wheat")
    .registerConstant("rice", "rice")
    .registerConstant("barn", "barn")
    .registerConstant("henhouse", "henhouse")
    .registerConstant("cow", "cow")
    .registerConstant("sheep", "sheep")
    .registerConstant("pig", "pig")
    .registerConstant("chicken", "chicken")
    .registerConstant("duck", "duck")
    .registerConstant("tree", "tree")
    .registerConstant("pumpkin", "pumpkin")
    .registerConstant("sunflower", "sunflower")
    .registerConstant("cactus", "cactus")
    .registerNamespace("Grounds", namespaceOf(GROUND_IDS))
    .registerNamespace("Items", namespaceOf(ITEM_IDS))
    .registerNamespace("Unlocks", namespaceOf(UNLOCK_IDS));
  return registry;
}
