import { ACTION_TICKS, WORLD_TICK_MS } from "../farm/ticks.ts";
import { MOVE_ANIMATION_MS } from "./game-animator.ts";
import type { DroneController } from "../drone/drone-controller.ts";
import { DroneManager } from "../drone/drone-manager.ts";
import { ENTITY_DEFINITIONS, type EntityId } from "../farm/farm-entities.ts";
import type { FarmState } from "../farm/farm-state.ts";
import type { ProgressionState } from "../progression/progression-state.ts";
import {
  GameApiError, type ActionEffect, type ApiContext, type ApiDescriptor, type ApiKind, type GameApiDefinition,
  type GameApiResponse, type ParsedArgs, type UnlockCondition,
} from "./api-types.ts";
import { PARAM_TYPES } from "./definitions.ts";
import type { GameApiRegistry } from "./registry.ts";

/** Plays the visible part of an action. State is already committed when this is called. */
export interface GameAnimator {
  play(effect: ActionEffect, signal: AbortSignal, droneId?: number): Promise<void>;
}

export const MAX_ACTIONS_PER_RUN = 500;
export const MAX_QUERIES_PER_RUN = 10_000;

/** Per-Run call budget. A fresh one is created for every Run. */
export class RunBudget {
  #actions: number;
  #queries: number;
  #elapsedTicks = 0;
  constructor(limits: Readonly<{ actions: number; queries: number }> = { actions: MAX_ACTIONS_PER_RUN, queries: MAX_QUERIES_PER_RUN }) {
    this.#actions = limits.actions;
    this.#queries = limits.queries;
  }
  get remaining(): Readonly<{ actions: number; queries: number }> {
    return { actions: this.#actions, queries: this.#queries };
  }
  /** The per-Drone counter starts at zero for each Python function. */
  markStart(_tick: number): void {}
  ticksSince(_tick: number): number { return this.#elapsedTicks; }
  resetStart(_tick: number): void { this.#elapsedTicks = 0; }
  charge(ticks: number): void { this.#elapsedTicks += ticks; }
  /** Charges one call. Game Core calls this exactly once per call, after all validation has passed. */
  consume(kind: ApiKind): void {
    if (kind === "action") {
      if (this.#actions <= 0) throw new GameApiError("limit_exceeded", `The program exceeded the limit of ${MAX_ACTIONS_PER_RUN} game actions per Run.`);
      this.#actions -= 1;
    } else if (kind === "query") {
      if (this.#queries <= 0) throw new GameApiError("limit_exceeded", `The program exceeded the limit of ${MAX_QUERIES_PER_RUN} Game API queries per Run.`);
      this.#queries -= 1;
    }
  }
}

export type GameCoreOptions = Readonly<{
  drone: DroneController;
  farm: FarmState;
  progression: ProgressionState;
  registry: GameApiRegistry;
  animator: GameAnimator;
  drones?: DroneManager;
}>;

export type CallOptions = Readonly<{ signal: AbortSignal; budget: RunBudget; drone?: DroneController; droneId?: number }>;

/**
 * Authoritative executor for Game API calls. For every call it: resolves the API,
 * checks the unlock, validates the arguments, charges the Run budget, then runs the
 * handler (which checks and commits state atomically), charges execution units, and only
 * afterwards waits for the animation. Autonomous world time advances separately. Python and the worker never touch state.
 */
const ACTION_WORLD_TICKS = Math.max(1, Math.ceil(MOVE_ANIMATION_MS / WORLD_TICK_MS));

export class GameCore {
  readonly drone: DroneController;
  readonly drones: DroneManager;
  readonly farm: FarmState;
  readonly progression: ProgressionState;
  readonly registry: GameApiRegistry;
  readonly #animator: GameAnimator;
  readonly #commitListeners = new Set<() => void>();

  constructor({ drone, drones, farm, progression, registry, animator }: GameCoreOptions) {
    if (drone.bounds.width !== drone.bounds.height) {
      throw new RangeError("Game API requires a square farm because get_world_size() returns a single number.");
    }
    if (farm.bounds.width !== drone.bounds.width || farm.bounds.height !== drone.bounds.height) {
      throw new RangeError("Drone and farm must use the same bounds.");
    }
    this.drone = drone;
    this.drones = drones ?? new DroneManager(drone);
    this.farm = farm;
    this.progression = progression;
    farm.connectUnlocks(node => progression.isUnlocked(node));
    this.registry = registry;
    this.#animator = animator;
  }

  /** Notified after an action's state change is committed and before its animation plays. */
  onCommit(listener: () => void): () => void {
    this.#commitListeners.add(listener);
    return () => { this.#commitListeners.delete(listener); };
  }

  isUnlocked = (condition: UnlockCondition): boolean =>
    condition.kind === "always" || this.progression.isUnlocked(condition.node);

  describeApis(): readonly ApiDescriptor[] {
    return this.registry.describe(this.isUnlocked);
  }

  async call(name: string, args: readonly unknown[], { signal, budget, drone = this.drone, droneId = 0 }: CallOptions): Promise<GameApiResponse> {
    try {
      const definition = this.registry.get(name);
      if (!definition) throw new GameApiError("unknown_api", unknownApiMessage(name, this.registry.names()));
      if (!this.isUnlocked(definition.unlock)) {
        const unlock = definition.unlock;
        throw new GameApiError("locked", `${definition.name}() is locked. ${unlock.kind === "research" ? `Research "${unlock.node}" to unlock it.` : "It is not available yet."}`);
      }
      // Pipeline: exists -> unlocked -> arguments -> target/entity validation -> budget -> commit -> charge -> animate.
      budget.markStart(this.farm.executionTick);
      const parsed = parseArguments(definition, args);
      const context = this.#context(budget, drone);
      definition.validate?.(context, parsed);
      budget.consume(definition.kind);

      const outcome = definition.handler(context, parsed);
      const ticks = outcome.ticks ?? definition.ticks;
      if (ticks > 0) {
        this.farm.chargeExecutionTicks(ticks);
        budget.charge(ticks);
      }
      this.#commitListeners.forEach(listener => listener());
      // Started at commit time, so the duration is counted from this action's own tick.
      const timed = ticks >= ACTION_TICKS ? this.farm.waitWorldTicks(ACTION_WORLD_TICKS, signal) : undefined;
      if (outcome.effect) {
        try {
          await this.#animator.play(outcome.effect, signal, droneId);
        } catch (cause) {
          // The action already happened and was paid for; report that only its animation failed.
          throw new GameApiError("animation_failed", `${definition.name}() completed, but its animation failed: ${cause instanceof Error ? cause.message : String(cause)}`);
        }
      }
      await timed;
      return { ok: true, value: outcome.value, ticks };
    } catch (cause) {
      if (cause instanceof GameApiError) return { ok: false, error: { code: cause.code, message: cause.message } };
      return { ok: false, error: { code: "internal", message: cause instanceof Error ? cause.message : String(cause) } };
    }
  }

  #context(budget: RunBudget, drone: DroneController = this.drone): ApiContext {
    return {
      drone,
      drones: this.drones,
      farm: this.farm,
      bounds: drone.bounds,
      isNodeUnlocked: (node: string) => this.progression.isUnlocked(node),
      runTicks: () => budget.ticksSince(this.farm.executionTick),
      resetRunTicks: () => budget.resetStart(this.farm.executionTick),
      requireEntityUnlocked: (entity: EntityId) => {
        const node = ENTITY_DEFINITIONS[entity].unlockNode;
        if (node !== null && !this.progression.isUnlocked(node)) {
          throw new GameApiError("locked", `${ENTITY_DEFINITIONS[entity].label} cannot be planted yet. Research "${node}" to unlock it.`);
        }
      },
    };
  }
}

function parseArguments(definition: GameApiDefinition, args: readonly unknown[]): ParsedArgs {
  const { name, params } = definition;
  const required = params.filter(param => !param.optional).length;
  if (args.length < required || args.length > params.length) {
    const arity = required === params.length ? `${params.length} argument${params.length === 1 ? "" : "s"}` : `${required} to ${params.length} arguments`;
    throw new GameApiError("bad_arguments", `${name}() takes ${arity} but ${args.length} ${args.length === 1 ? "was" : "were"} given.`);
  }
  return params.map((param, index) => {
    const value = index < args.length ? args[index] : null;
    if (param.optional && (value === null || value === undefined)) return null;
    const type = PARAM_TYPES[param.type];
    if (!type.isValid(value)) {
      throw new GameApiError("bad_arguments", `${name}() expects ${type.expected} for "${param.name}", got ${describeValue(value)}.`);
    }
    return value as string | number;
  });
}

function describeValue(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : value === null || value === undefined ? "None" : String(value);
}

function unknownApiMessage(name: string, known: readonly string[]): string {
  const suggestion = known.find(candidate => editDistance(candidate, name) <= 2);
  return `Unknown Game API function "${name}".${suggestion ? ` Did you mean ${suggestion}()?` : ""}`;
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}
