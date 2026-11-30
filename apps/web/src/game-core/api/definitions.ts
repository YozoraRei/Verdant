import { DIRECTIONS, type Direction } from "../drone/drone-state.ts";
import { ENTITY_IDS, GROUND_IDS, isEntityId, type EntityId } from "../farm/farm-entities.ts";
import { ITEM_IDS, isItemId, type ItemId } from "../farm/items.ts";
import { GameApiRegistry } from "./registry.ts";
import type { ApiParam, GameApiDefinition, ParamType } from "./api-types.ts";

const research = (node: string) => ({ kind: "research", node }) as const;

const DIRECTION_PARAM: ApiParam = { name: "direction", type: "direction", description: "North, East, South or West." };
const ENTITY_PARAM: ApiParam = { name: "entity", type: "entity", description: "An entity such as Entities.Grass or Entities.Carrot." };
const ITEM_PARAM: ApiParam = { name: "item", type: "item", description: "An item such as Items.Hay." };

const pascal = (id: string) => id.split("-").map(part => part[0].toUpperCase() + part.slice(1)).join("");
const namespaceOf = (ids: readonly string[]) => Object.fromEntries(ids.map(id => [pascal(id), id]));

/** Validators and the wording used in "expected ..." errors, per parameter type. */
export const PARAM_TYPES: Readonly<Record<ParamType, Readonly<{ isValid: (value: string) => boolean; expected: string }>>> = {
  direction: { isValid: value => (DIRECTIONS as readonly string[]).includes(value), expected: "North, East, South, or West" },
  entity: { isValid: isEntityId, expected: ENTITY_IDS.map(id => `Entities.${pascal(id)}`).join(" or ") },
  item: { isValid: isItemId, expected: "an item such as Items.Hay" },
};

const DEFINITIONS: readonly GameApiDefinition[] = [
  // ---- Core ----
  {
    name: "move", group: "core", kind: "action", unlock: research("Expand"), ticks: 1, returns: "bool",
    summary: "Move the drone one tile. Crossing an edge wraps to the opposite side. Returns True.",
    params: [DIRECTION_PARAM],
    handler: ({ drone }, [direction]) => {
      const result = drone.tryMove(direction as Direction);
      return { value: true, effect: { kind: "move", to: result.to, wrapped: result.wrapped } };
    },
  },
  {
    name: "get_world_size", group: "core", kind: "query", unlock: research("Expand"), ticks: 0, returns: "int",
    summary: "The width (and height) of the farm in tiles.", params: [],
    handler: ({ bounds }) => ({ value: bounds.width }),
  },
  {
    name: "get_pos_x", group: "core", kind: "query", unlock: research("Senses"), ticks: 0, returns: "int",
    summary: "The drone's current X tile coordinate.", params: [],
    handler: ({ drone }) => ({ value: drone.position[0] }),
  },
  {
    name: "get_pos_y", group: "core", kind: "query", unlock: research("Senses"), ticks: 0, returns: "int",
    summary: "The drone's current Y tile coordinate.", params: [],
    handler: ({ drone }) => ({ value: drone.position[1] }),
  },
  // ---- Farming ----
  {
    name: "can_harvest", group: "farming", kind: "query", unlock: research("Senses"), ticks: 0, returns: "bool",
    summary: "True when the tile under the drone holds a fully grown entity.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.canHarvestAt(drone.position) }),
  },
  {
    name: "harvest", group: "farming", kind: "action", unlock: research("Grass"), ticks: 1, returns: "bool",
    summary: "Harvest the fully grown entity under the drone and collect its yield. Returns False (and does nothing) if there is nothing ready.",
    params: [],
    handler: ({ drone, farm }) => {
      const result = farm.harvestAt(drone.position);
      return {
        value: result.harvested,
        effect: result.harvested ? { kind: "harvest", at: drone.position, entity: result.entity, success: true } : undefined,
      };
    },
  },
  {
    name: "plant", group: "farming", kind: "action", unlock: research("Plant"), ticks: 1, returns: "bool",
    summary: "Plant an entity on the tile under the drone. Returns False if the tile is occupied, the ground is wrong for the entity, or you cannot afford it.",
    params: [ENTITY_PARAM],
    validate: ({ requireEntityUnlocked }, [entity]) => requireEntityUnlocked(entity as EntityId),
    handler: ({ drone, farm }, [entity]) => {
      const result = farm.plantAt(drone.position, entity as EntityId);
      return {
        value: result.planted,
        effect: result.planted ? { kind: "plant", at: drone.position, entity: entity as EntityId, success: true } : undefined,
      };
    },
  },
  {
    name: "till", group: "farming", kind: "action", unlock: research("Carrots"), ticks: 1, returns: "None",
    summary: "Toggle the tile under the drone between grassland and soil. Tilling removes whatever was growing there.",
    params: [],
    handler: ({ drone, farm }) => {
      const ground = farm.tillAt(drone.position);
      return { value: null, effect: { kind: "till", at: drone.position, ground } };
    },
  },
  {
    name: "get_entity_type", group: "farming", kind: "query", unlock: research("Senses"), ticks: 0, returns: "str | None",
    summary: "The entity growing under the drone (for example Entities.Grass), or None if the tile is empty.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.entityAt(drone.position)?.type ?? null }),
  },
  {
    name: "get_ground_type", group: "farming", kind: "query", unlock: research("Senses"), ticks: 0, returns: "str",
    summary: "The ground under the drone: Grounds.Grassland or Grounds.Soil.", params: [],
    handler: ({ drone, farm }) => ({ value: farm.groundAt(drone.position) }),
  },
  // ---- Advanced (only what already has real game logic) ----
  {
    name: "num_items", group: "advanced", kind: "query", unlock: research("Senses"), ticks: 0, returns: "int",
    summary: "How many of an item you currently hold.", params: [ITEM_PARAM],
    handler: ({ farm }, [item]) => ({ value: farm.itemCount(item as ItemId) }),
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
    .registerNamespace("Entities", namespaceOf(ENTITY_IDS))
    .registerNamespace("Grounds", namespaceOf(GROUND_IDS))
    .registerNamespace("Items", namespaceOf(ITEM_IDS));
  return registry;
}
