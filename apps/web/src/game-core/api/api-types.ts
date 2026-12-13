import type { Position } from "../drone/drone-state.ts";
import type { FarmBounds } from "../farm/farm-bounds.ts";
import type { DroneController } from "../drone/drone-controller.ts";
import type { DroneManager } from "../drone/drone-manager.ts";
import type { FarmState } from "../farm/farm-state.ts";
import type { EntityId, GroundId } from "../farm/farm-entities.ts";
import type { AnimalId } from "../farm/world-expansion.ts";
import type { UnlockResult } from "../progression/progression-state.ts";

/** Values that can cross the Python <-> Game Core boundary. Records become Python dicts (get_cost). */
export type ApiValue = null | boolean | number | string | readonly ApiValue[] | Readonly<{ [key: string]: ApiValue }>;

export type ApiGroup = "core" | "farming" | "advanced";

/**
 * How an argument is validated. Constants (directions, entities, items, unlocks) are plain strings in Python;
 * "thing" accepts a direct plant constant, a Grounds / Items / Unlocks member, or an unlock ID.
 */
export type ParamType = "direction" | "entity" | "building" | "item" | "integer" | "thing" | "unlock" | "string";
export type ApiParam = Readonly<{
  name: string;
  type: ParamType;
  description: string;
  /** TFWR optional parameter (use_item's n, measure's direction): may be left out or passed as None. */
  optional?: boolean;
  /** How the default reads in the signature, e.g. "1" or "None". */
  defaultText?: string;
}>;
export type ApiReturn = "None" | "bool" | "int" | "float" | "int | None" | "tuple[int, int]" | "list[int]" | "tuple[int, int] | int | None" | "str | None" | "str" | "dict" | "Any";

export type UnlockCondition =
  | Readonly<{ kind: "always" }>
  | Readonly<{ kind: "research"; node: string }>;

/** "action" calls take game time and animate; "query" calls are instant and free. */
export type ApiKind = "action" | "query" | "system";

/** Visual/world effect of a committed action, played after the state change. */
export type ActionEffect =
  | Readonly<{ kind: "move"; from: Position; to: Position; wrapped: boolean }>
  | Readonly<{ kind: "harvest"; at: Position; entity: EntityId | "beehive" | null; success: boolean }>
  | Readonly<{ kind: "plant"; at: Position; entity: EntityId; success: boolean }>
  | Readonly<{ kind: "build"; at: Position; building: "beehive" | "barn" | "henhouse" }>
  | Readonly<{ kind: "till"; at: Position; ground: GroundId }>
  | Readonly<{ kind: "butcher"; animalId: string; animalType: AnimalId; at: readonly [number, number]; slaughterhouse: readonly [number, number]; returnTo: Position }>;

export type ApiOutcome = Readonly<{
  value: ApiValue;
  effect?: ActionEffect;
  /** Overrides the definition's `ticks` for this call (TFWR actions cost 200 ticks on success and 1 when they fail). */
  ticks?: number;
}>;

/** What a handler may touch. Handlers are synchronous: they check, then commit, atomically. */
export type ApiContext = Readonly<{
  drone: DroneController;
  drones: DroneManager;
  farm: FarmState;
  bounds: FarmBounds;
  /** Throws the right "locked" error if the entity's research node is not unlocked. Use from `validate`. */
  requireEntityUnlocked(entity: EntityId): void;
  isNodeUnlocked(node: string): boolean;
  /** Purchase a research node using the same validated transaction as the Research Tree UI. */
  unlockResearch(nodeId: string): UnlockResult;
  /** Ticks executed since this Run started (what get_tick_count() reports). */
  runTicks(): number;
  /** Reset get_tick_count() after clear() resets execution time. */
  resetRunTicks?(): void;
}>;

/** Validated arguments. Optional parameters that were left out arrive as null. */
export type ParsedArgs = readonly (string | number | null)[];

export type GameApiDefinition = Readonly<{
  name: string;
  /** Optional player-facing signature when the worker bridge uses a different wire format. */
  signature?: string;
  group: ApiGroup;
  kind: ApiKind;
  summary: string;
  params: readonly ApiParam[];
  returns: ApiReturn;
  unlock: UnlockCondition;
  /**
   * Game ticks consumed by one call: 200 for a successful action, 1 for a query (0 for the free timing queries).
   * A handler returns `ticks` to override this, e.g. 1 for a failed action.
   */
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

/** "unsupported": a real TFWR feature that Verdant does not simulate yet (mazes, dinosaurs, unlock costs...). */
export type ApiErrorCode = "unknown_api" | "locked" | "bad_arguments" | "unsupported" | "limit_exceeded" | "stopped" | "timeout" | "animation_failed" | "internal";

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
  /** `minArgs` < `params.length` when trailing parameters are optional. */
  apis: ReadonlyArray<Readonly<{ name: string; params: readonly string[]; minArgs: number; doc: string }>>;
  constants: Readonly<Record<string, string>>;
  namespaces: Readonly<Record<string, Readonly<Record<string, string>>>>;
}>;
