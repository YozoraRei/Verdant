import type { Position } from "../drone/drone-state.ts";
import type { FarmBounds } from "../farm/farm-bounds.ts";
import type { DroneController } from "../drone/drone-controller.ts";
import type { FarmState } from "../farm/farm-state.ts";
import type { EntityId, GroundId } from "../farm/farm-entities.ts";

/** Values that can cross the Python <-> Game Core boundary. */
export type ApiValue = null | boolean | number | string;

export type ApiGroup = "core" | "farming" | "advanced";

/** How an argument is validated. Constants (directions, entities, items) are plain strings in Python. */
export type ParamType = "direction" | "entity" | "item";
export type ApiParam = Readonly<{ name: string; type: ParamType; description: string }>;
export type ApiReturn = "None" | "bool" | "int" | "str | None" | "str";

export type UnlockCondition =
  | Readonly<{ kind: "always" }>
  | Readonly<{ kind: "research"; node: string }>;

/** "action" calls take game time and animate; "query" calls are instant and free. */
export type ApiKind = "action" | "query";

/** Visual/world effect of a committed action, played after the state change. */
export type ActionEffect =
  | Readonly<{ kind: "move"; to: Position; wrapped: boolean }>
  | Readonly<{ kind: "harvest"; at: Position; entity: EntityId | null; success: boolean }>
  | Readonly<{ kind: "plant"; at: Position; entity: EntityId; success: boolean }>
  | Readonly<{ kind: "till"; at: Position; ground: GroundId }>;

export type ApiOutcome = Readonly<{ value: ApiValue; effect?: ActionEffect }>;

/** What a handler may touch. Handlers are synchronous: they check, then commit, atomically. */
export type ApiContext = Readonly<{
  drone: DroneController;
  farm: FarmState;
  bounds: FarmBounds;
  /** Throws the right "locked" error if the entity's research node is not unlocked. Use from `validate`. */
  requireEntityUnlocked(entity: EntityId): void;
}>;

export type ParsedArgs = readonly string[];

export type GameApiDefinition = Readonly<{
  name: string;
  group: ApiGroup;
  kind: ApiKind;
  summary: string;
  params: readonly ApiParam[];
  returns: ApiReturn;
  unlock: UnlockCondition;
  /** Game ticks consumed by one call. Queries must be 0. */
  ticks: number;
  /**
   * Rejects the call (by throwing GameApiError) before anything is spent or changed: target and
   * entity unlocks, hard farm-state errors. Runs after unlock + argument checks and before the Run
   * budget is charged. Refusals that are ordinary game results (harvesting an unripe tile returns
   * False) belong in the handler: those are real actions that take game time.
   */
  validate?: (context: ApiContext, args: ParsedArgs) => void;
  /** Executes a fully validated call: commit state atomically, describe the animation. Must not reject the call. */
  handler: (context: ApiContext, args: ParsedArgs) => ApiOutcome;
}>;

export type ApiErrorCode = "unknown_api" | "locked" | "bad_arguments" | "limit_exceeded" | "stopped" | "timeout" | "animation_failed" | "internal";

export type GameApiResponse =
  | Readonly<{ ok: true; value: ApiValue }>
  | Readonly<{ ok: false; error: Readonly<{ code: ApiErrorCode; message: string }> }>;

export class GameApiError extends Error {
  readonly code: ApiErrorCode;
  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = "GameApiError";
    this.code = code;
  }
}

/** Serializable description used by the editor (autocomplete, tooltips). */
export type ApiDescriptor = Readonly<{
  name: string;
  group: ApiGroup;
  kind: ApiKind;
  signature: string;
  summary: string;
  params: readonly ApiParam[];
  returns: ApiReturn;
  ticks: number;
  unlocked: boolean;
  unlockHint: string | null;
}>;

/** Python-side bindings generated from the registry. Contains no game logic. */
export type PythonApiManifest = Readonly<{
  apis: ReadonlyArray<Readonly<{ name: string; params: readonly string[]; doc: string }>>;
  constants: Readonly<Record<string, string>>;
  namespaces: Readonly<Record<string, Readonly<Record<string, string>>>>;
}>;
