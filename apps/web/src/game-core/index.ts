export { DEFAULT_FARM_BOUNDS, assertValidBounds, isInsideFarm, type FarmBounds } from "./farm/farm-bounds.ts";
export {
  DIRECTIONS, DIRECTION_DELTAS, ORIGIN, formatPosition, isDirection, planReturnPath, samePosition, stepPosition,
  type Direction, type Position,
} from "./drone/drone-state.ts";
export { DroneController, type MoveResult } from "./drone/drone-controller.ts";
export { DroneManager, type DroneSnapshot, type DroneTask, type ManagedDrone } from "./drone/drone-manager.ts";
export type { Command, MoveCommand, ParseError, ParseResult } from "./commands/command-types.ts";
export { parseProgram } from "./commands/command-parser.ts";
export {
  DEFAULT_MOVE_DURATION_MS, ExecutionController,
  type DroneAnimator, type ExecutionOptions, type ExecutionSnapshot, type ExecutionState, type RunOutcome,
} from "./runtime/execution-controller.ts";

export {
  PythonRuntimeController,
  type PythonExecutionIssue,
  type PythonExecutionSnapshot,
  type PythonExecutionState,
  type PythonRunOutcome,
  type PythonRuntimeOptions,
} from "./runtime/python-runtime-controller.ts";

export { FarmState, type BeeSnapshot, type BeehiveSnapshot, type BeeState, type FarmSnapshot, type TileSnapshot } from "./farm/farm-state.ts";
export { ITEM_IDS, type Inventory, type ItemId } from "./farm/items.ts";
export { ENTITY_DEFINITIONS, type EntityId, type GroundId } from "./farm/farm-entities.ts";
export { INITIAL_UNLOCKED_NODES, ProgressionState, type NodeStatus, type ProgressionSnapshot } from "./progression/progression-state.ts";
export { RESEARCH_EDGES, RESEARCH_NODES, researchParentOf, type ResearchNodeDefinition } from "./progression/research-tree.ts";
export type { ApiDescriptor, GameApiDefinition, GameApiResponse } from "./api/api-types.ts";
export { createDefaultRegistry } from "./api/definitions.ts";
export { GameApiRegistry } from "./api/registry.ts";
export { GameCore, RunBudget } from "./api/game-core.ts";

export { WorldTickController } from "./runtime/world-tick-controller.ts";
export { TICKS_PER_SECOND, WORLD_TICKS_PER_SECOND, WORLD_TICK_MS } from "./farm/ticks.ts";
