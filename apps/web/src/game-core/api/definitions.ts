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
  string: { isValid: value => typeof value === "string", expected: "text" },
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
    summary: "Reset plots, buildings, animals, beehives, bees, maze, drone position and clocks while preserving inventory quantities.",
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
    summary: "Move one tile. Farm edges wrap; maze hedges block movement. Returns False when a wall blocks the step.",
    params: [DIRECTION_PARAM],
    handler: ({ drone, farm }, [direction]) => {
      if (!farm.canMoveAt(drone.position,direction as Direction)) return { value:false,ticks:MINIMAL_TICKS };
      const result = drone.tryMove(direction as Direction);
      return { value: true, effect: { kind: "move", from: result.from, to: result.to, wrapped: result.wrapped } };
    },
  },
  {
    name: "can_move", group: "core", kind: "query", unlock: research("Expand"), ticks: MINIMAL_TICKS, returns: "bool",
    summary: "True if the next tile is reachable without crossing a maze hedge. Farm edges otherwise wrap around.",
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
    summary: "Harvest the entity under the drone. A maze treasure yields Gold; crops retain their existing maturity and harvest rules.",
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
    summary: "Build a beehive or place a Barn/Henhouse fence on the plot under the drone without changing its ground. Planting is blocked while the fence exists; build the same shelter again to remove it when no animal is assigned to that plot. Connected same-species shelter plots form a roaming pen.",
    params: [BUILDING_PARAM],
    validate: (_context,[building])=>{if(!["beehive","barn","henhouse"].includes(String(building)))unsupported("Unsupported building.");},
    handler: ({drone,farm},[building])=>{const ok=building==="beehive"?farm.buildBeehiveAt(drone.position):farm.buildAt(drone.position,building as "barn"|"henhouse");return ok?{value:true,effect:{kind:"build",at:drone.position,building:building as "beehive"|"barn"|"henhouse"}}:{value:false,ticks:MINIMAL_TICKS};},
  },
  {
    name: "till", group: "farming", kind: "action", unlock: research("Carrots"), ticks: ACTION_TICKS, returns: "None",
    summary: "Grassland -> Soil, Soil -> Grassland, Water -> Soil. Clears the current tile entity.",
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
    summary: "The plant or entity under the drone, including Treasure when the drone reaches it, or None if empty.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.entityAt(drone.position)?.type ?? null }),
  },
  {
    name: "get_ground_type", group: "farming", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "str",
    summary: "The ground under the drone: Grounds.Grassland, Grounds.Soil or Grounds.Water.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.groundAt(drone.position) }),
  },
  {
    name: "get_water", group: "farming", kind: "query", unlock: research("Watering"), ticks: MINIMAL_TICKS, returns: "float",
    summary: "The water level of the ground under the drone, between 0 and 1. Plants grow 1x as fast at 0 and 5x as fast at 1.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.waterAt(drone.position) }),
  },
  {
    name: "use_item", group: "farming", kind: "action", unlock: research("Plant"), ticks: ACTION_TICKS, returns: "bool",
    summary: "Use Water or Fertilizer on the current tile. Weird_Substance on a Bush creates an n x n maze, bounded by the available farm area; using it on Treasure relocates it.",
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
    name: "measure", group: "farming", kind: "query", unlock: research("Senses"), ticks: MINIMAL_TICKS, returns: "tuple[int, int] | int | None",
    summary: "Measure sunflowers, cacti and pumpkins as before; in a maze, returns the absolute x/y treasure coordinates as a Python tuple.",
    params: [OPTIONAL_DIRECTION_PARAM],
    handler: ({ drone, farm, bounds }, [direction]) => {
      const target = direction === null ? drone.position : wrappedStep(drone.position, direction as Direction, bounds).to;
      const treasure = farm.measureTreasureAt(drone.position);
      return { value: treasure ? [treasure[0], treasure[1]] : farm.measureAt(target) };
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
    summary:"Add an animal to a connected Barn/Henhouse pen. A pen holds 1 animal per 4 plots, then gains 1 capacity for every 2 additional plots, up to 16 animals of each species globally. Adjacent plots occupied by different species remain separated.",params:[ANIMAL_PARAM],
    handler:({drone,farm},[animal])=>farm.addAnimalAt(drone.position,animal as "cow"|"sheep"|"pig"|"chicken"|"duck")?{value:true}:{value:false,ticks:MINIMAL_TICKS},
  },
  {
    name:"feed",group:"farming",kind:"action",unlock:research("Plant"),ticks:ACTION_TICKS,returns:"bool",
    summary:"Feed one hungry animal in the shelter under the drone using Hay (Cow/Sheep), Carrot (Pig) or Rice (Chicken/Duck).",params:[],
    handler:({drone,farm})=>farm.feedAt(drone.position)?{value:true}:{value:false,ticks:MINIMAL_TICKS},
  },
  {
    name:"butcher",group:"farming",kind:"action",unlock:research("Plant"),ticks:ACTION_TICKS,returns:"bool",
    summary:"Randomly pick one animal from the connected pen under the drone, carry it to the slaughterhouse, store its meat and return to the starting plot. Returns False if the pen is empty or meat storage is full.",
    params:[],
    handler:({drone,farm})=>{
      const animal=farm.butcherAt(drone.position);
      return animal
        ? {value:true,effect:{kind:"butcher",animalId:animal.id,animalType:animal.type,at:animal.position,slaughterhouse:[-2.6,14.6],returnTo:drone.position}}
        : {value:false,ticks:MINIMAL_TICKS};
    },
  },
  {
    name: "get_pen_population", group: "farming", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "Number of animals in the connected pen under the Drone. Returns 0 when the Drone is not standing on a Barn or Henhouse plot.",
    params: [],
    handler: ({ drone, farm }) => {
      const building = farm.getSnapshot().buildings.find(plot =>
        plot.position[0] === drone.position[0] && plot.position[1] === drone.position[1]
      );
      return { value: building?.population ?? 0 };
    },
  },
  {
    name: "get_pen_capacity", group: "farming", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "Animal capacity of the connected pen under the Drone. Returns 0 when the Drone is not standing on a Barn or Henhouse plot.",
    params: [],
    handler: ({ drone, farm }) => {
      const building = farm.getSnapshot().buildings.find(plot =>
        plot.position[0] === drone.position[0] && plot.position[1] === drone.position[1]
      );
      return { value: building?.capacity ?? 0 };
    },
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
  // ---- Multiple drones -------------------------------------------------------------------------------
  {
    name: "spawn_drone", signature: "spawn_drone(function, *args)", group: "advanced", kind: "action", unlock: research("Megafarm"), ticks: ACTION_TICKS, returns: "int | None",
    summary: "Spawn an independent Drone at the current position and run a Python function with copied arguments.",
    params: [
      { name: "function_name", type: "string", description: "Name of the Python function to run." },
      { name: "function_payload_json", type: "string", description: "Serialized Python function code and captured values." },
      { name: "source", type: "string", description: "Isolated Python function source for the spawned Drone." },
      { name: "args_json", type: "string", description: "JSON-encoded copied function arguments." },
      { name: "globals_json", type: "string", description: "JSON-encoded copy of the caller's serializable globals." },
      { name: "modules_json", type: "string", description: "Workspace modules available to the spawned Drone." },
    ],
    handler: ({ drone, drones }, [functionName, functionPayloadJson, source, argsJson, globalsJson, modulesJson]) => {
      let args: unknown[], globals: Record<string, unknown>, modules: Record<string, string>;
      try {
        args = JSON.parse(String(argsJson)) as unknown[];
        globals = JSON.parse(String(globalsJson)) as Record<string, unknown>;
        modules = JSON.parse(String(modulesJson)) as Record<string, string>;
      } catch {
        throw new GameApiError("bad_arguments", "spawn_drone() received invalid copied arguments.");
      }
      if (!Array.isArray(args) || globals === null || typeof globals !== "object" || Array.isArray(globals) || modules === null || typeof modules !== "object" || Array.isArray(modules)) {
        throw new GameApiError("bad_arguments", "spawn_drone() expects JSON arguments and a globals dictionary.");
      }
      const child = drones.spawn({
        functionName: String(functionName), functionPayload: String(functionPayloadJson), source: String(source), args, globals, modules,
      }, drone.position);
      return { value: child?.id ?? null, ticks: child ? ACTION_TICKS : MINIMAL_TICKS };
    },
  },
  {
    name: "get_drone_pos_x", group: "advanced", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "X tile coordinate of a spawned Drone handle. Useful for coordinating a one-tile gap between independent workers.",
    params: [{ name: "drone", type: "integer", description: "Handle returned by spawn_drone()." }],
    handler: ({ drones }, [id]) => {
      const target = drones.get(Number(id));
      if (!target) throw new GameApiError("bad_arguments", "Unknown Drone handle.");
      return { value: target.controller.position[0] };
    },
  },
  {
    name: "get_drone_position", group: "advanced", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "tuple[int, int]",
    summary: "Logical (x, y) tile coordinate of a spawned Drone handle.",
    params: [{ name: "drone", type: "integer", description: "Handle returned by spawn_drone()." }],
    handler: ({ drones }, [id]) => {
      const target = drones.get(Number(id));
      if (!target) throw new GameApiError("bad_arguments", "Unknown Drone handle.");
      return { value: [target.controller.position[0], target.controller.position[1]] };
    },
  },
  {
    name: "get_drone_pos_y", group: "advanced", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "Y tile coordinate of a spawned Drone handle.",
    params: [{ name: "drone", type: "integer", description: "Handle returned by spawn_drone()." }],
    handler: ({ drones }, [id]) => {
      const target = drones.get(Number(id));
      if (!target) throw new GameApiError("bad_arguments", "Unknown Drone handle.");
      return { value: target.controller.position[1] };
    },
  },
  {
    name: "num_drones", group: "advanced", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "Number of Drones whose functions are still executing, including the original Drone while its function is running.",
    params: [],
    handler: ({ drones }) => ({ value: drones.count }),
  },
  {
    name: "max_drones", group: "advanced", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "int",
    summary: "Maximum number of Drones that can exist simultaneously.",
    params: [],
    handler: ({ drones }) => ({ value: drones.maxDrones }),
  },
  {
    name: "has_finished", group: "advanced", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "bool",
    summary: "Check whether a spawned Drone has finished without waiting.",
    params: [{ name: "drone", type: "integer", description: "Handle returned by spawn_drone()." }],
    handler: ({ drones }, [id]) => {
      try { return { value: drones.hasFinished(Number(id)) }; }
      catch (cause) { throw new GameApiError("bad_arguments", cause instanceof Error ? cause.message : String(cause)); }
    },
  },
  {
    name: "wait_for", group: "advanced", kind: "query", unlock: research("Megafarm"), ticks: MINIMAL_TICKS, returns: "Any",
    summary: "Wait for a spawned Drone to finish and return its function result. Waiting consumes no execution units until the Drone has already finished.",
    params: [{ name: "drone", type: "integer", description: "Handle returned by spawn_drone()." }],
    handler: ({ drones }, [id]) => {
      try { const handle = Number(id); const alreadyFinished = drones.hasFinished(handle); return { value: handle, ticks: alreadyFinished ? MINIMAL_TICKS : 0 }; }
      catch (cause) { throw new GameApiError("bad_arguments", cause instanceof Error ? cause.message : String(cause)); }
    },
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
    .registerConstant("hedge", "hedge")
    .registerConstant("treasure", "treasure")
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
