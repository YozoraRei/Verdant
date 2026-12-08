import { parseProgram } from "../commands/command-parser.ts";
import type { ParseError } from "../commands/command-types.ts";
import type { DroneController } from "../drone/drone-controller.ts";
import type { Position } from "../drone/drone-state.ts";

export type ExecutionState = "idle" | "running" | "completed" | "stopped" | "error";
export type RunOutcome = "busy" | "invalid" | "completed" | "stopped" | "error";

export type ExecutionSnapshot = Readonly<{
  state: ExecutionState;
  position: Position;
  message: string | null;
  errors: readonly ParseError[];
  currentLine: number | null;
}>;

/** Renderer contract. Wrapped moves animate a return flight to the opposite edge. */
export interface DroneAnimator {
  moveTo(
    target: Position,
    durationMs: number,
    signal: AbortSignal,
    options?: Readonly<{ wrapped?: boolean }>,
  ): Promise<void>;
}

export type ExecutionOptions = Readonly<{
  drone: DroneController;
  animator: DroneAnimator;
  moveDurationMs?: number;
}>;

/**
 * Temporary maximum drone speed matching five TFWR Speed upgrades (1.5^5).
 * The base 400 ms tile animation is divided by the maximum 7.59375x multiplier.
 */
export const TFWR_MAX_SPEED_MULTIPLIER = 1.5 ** 5;
export const BASE_MOVE_DURATION_MS = 400;
export const DEFAULT_MOVE_DURATION_MS = BASE_MOVE_DURATION_MS / TFWR_MAX_SPEED_MULTIPLIER;

export class ExecutionController {
  readonly #drone: DroneController;
  readonly #animator: DroneAnimator;
  readonly #moveDurationMs: number;
  readonly #listeners = new Set<() => void>();
  #abort: AbortController | null = null;
  #snapshot: ExecutionSnapshot;

  constructor({ drone, animator, moveDurationMs = DEFAULT_MOVE_DURATION_MS }: ExecutionOptions) {
    this.#drone = drone;
    this.#animator = animator;
    this.#moveDurationMs = moveDurationMs;
    this.#snapshot = {
      state: "idle", position: drone.position, message: null, errors: [], currentLine: null,
    };
  }

  getSnapshot = (): ExecutionSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  get isBusy(): boolean {
    return this.#abort !== null;
  }

  /** Validates the whole program, then executes every command in sequence. */
  async run(source: string): Promise<RunOutcome> {
    if (this.#abort !== null) return "busy";

    const parsed = parseProgram(source);
    if (!parsed.ok) {
      const first = parsed.errors[0];
      this.#publish({
        state: "error", message: `Line ${first.line}: ${first.message}`,
        errors: parsed.errors, currentLine: first.line,
      });
      return "invalid";
    }

    const abort = new AbortController();
    this.#abort = abort;
    this.#publish({ state: "running", message: null, errors: [], currentLine: null });

    try {
      for (const command of parsed.commands) {
        if (abort.signal.aborted) return this.#finishStopped();
        this.#publish({ currentLine: command.line });

        const result = this.#drone.tryMove(command.direction);
        this.#publish({});
        await this.#animator.moveTo(result.to, this.#moveDurationMs, abort.signal, { wrapped: result.wrapped });
      }
      if (abort.signal.aborted) return this.#finishStopped();
      this.#settle({
        state: "completed", currentLine: null,
        message: parsed.commands.length === 0 ? "Nothing to run: the program has no commands." : "Program finished.",
      });
      return "completed";
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      this.#settle({ state: "error", currentLine: null, message: `Execution failed: ${detail}` });
      return "error";
    } finally {
      if (this.#abort === abort) this.#abort = null;
    }
  }

  stop(): void {
    this.#abort?.abort();
  }

  #finishStopped(): RunOutcome {
    this.#settle({ state: "stopped", currentLine: null, message: `Stopped at [${this.#drone.position[0]}, ${this.#drone.position[1]}].` });
    return "stopped";
  }

  #settle(patch: Partial<Omit<ExecutionSnapshot, "position">>): void {
    this.#abort = null;
    this.#publish(patch);
  }

  #publish(patch: Partial<Omit<ExecutionSnapshot, "position">>): void {
    this.#snapshot = { ...this.#snapshot, ...patch, position: this.#drone.position };
    this.#listeners.forEach(listener => listener());
  }
}
