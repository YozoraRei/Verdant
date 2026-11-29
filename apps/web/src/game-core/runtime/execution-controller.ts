import { parseProgram } from "../commands/command-parser.ts";
import type { ParseError } from "../commands/command-types.ts";
import type { DroneController } from "../drone/drone-controller.ts";
import { formatPosition, ORIGIN, type Position } from "../drone/drone-state.ts";

export type ExecutionState = "idle" | "running" | "returning" | "completed" | "stopped" | "error";

/** Result of `run()`: "busy" and "invalid" mean nothing was executed. */
export type RunOutcome = "busy" | "invalid" | "completed" | "stopped" | "error";

export type ExecutionSnapshot = Readonly<{
  state: ExecutionState;
  /** Authoritative logical drone position at the time of the snapshot. */
  position: Position;
  /** Human-readable status for the player, or null when there is nothing to say. */
  message: string | null;
  /** Set when the last run hit the farm boundary and the drone auto-returned. */
  boundaryViolation: boolean;
  /** Syntax errors of the last rejected program. */
  errors: readonly ParseError[];
  /** Source line of the command being executed, if any. */
  currentLine: number | null;
}>;

/**
 * The renderer side of the contract. Implementations animate the drone to the
 * target tile and resolve when finished. When `signal` aborts they must
 * finish immediately by placing the drone on `target` (so the picture matches
 * the logical position, which was already updated) and resolve.
 */
export interface DroneAnimator {
  moveTo(target: Position, durationMs: number, signal: AbortSignal): Promise<void>;
}

export type ExecutionOptions = Readonly<{
  drone: DroneController;
  animator: DroneAnimator;
  /** Animation time per tile. Default 400 ms. */
  moveDurationMs?: number;
}>;

export const DEFAULT_MOVE_DURATION_MS = 400;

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
      state: "idle", position: drone.position, message: null,
      boundaryViolation: false, errors: [], currentLine: null,
    };
  }

  /** Stable between changes, so it can back React's useSyncExternalStore. */
  getSnapshot = (): ExecutionSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  get isBusy(): boolean {
    return this.#abort !== null;
  }

  /** Validates the whole program, then executes it one command at a time. */
  async run(source: string): Promise<RunOutcome> {
    if (this.#abort !== null) return "busy";

    const parsed = parseProgram(source);
    if (!parsed.ok) {
      const first = parsed.errors[0];
      this.#publish({
        state: "error", message: `Line ${first.line}: ${first.message}`,
        boundaryViolation: false, errors: parsed.errors, currentLine: first.line,
      });
      return "invalid";
    }

    const abort = new AbortController();
    this.#abort = abort;
    this.#publish({ state: "running", message: null, boundaryViolation: false, errors: [], currentLine: null });

    try {
      for (const command of parsed.commands) {
        if (abort.signal.aborted) return this.#finishStopped();
        this.#publish({ currentLine: command.line });

        const result = this.#drone.tryMove(command.direction);
        if (!result.ok) {
          return await this.#returnToOrigin(abort.signal, result.attempted);
        }
        this.#publish({});
        await this.#animator.moveTo(result.to, this.#moveDurationMs, abort.signal);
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
      // A listener may already have started the next run; only release our own.
      if (this.#abort === abort) this.#abort = null;
    }
  }

  /**
   * Cancels the current run. The in-flight animation is told to finish at its
   * target tile; the drone keeps its logical position (no reset to origin).
   * The state becomes "stopped" once the run loop acknowledges the abort.
   */
  stop(): void {
    this.#abort?.abort();
  }

  async #returnToOrigin(signal: AbortSignal, attempted: Position): Promise<RunOutcome> {
    const from = this.#drone.position;
    this.#publish({
      state: "returning", boundaryViolation: true, currentLine: null,
      message: `The drone tried to move to ${formatPosition(attempted)}, outside the farm. Returning to ${formatPosition(ORIGIN)}…`,
    });
    for (const step of this.#drone.planReturn()) {
      if (signal.aborted) return this.#finishStopped();
      this.#drone.stepTo(step);
      this.#publish({});
      await this.#animator.moveTo(step, this.#moveDurationMs, signal);
    }
    if (signal.aborted) return this.#finishStopped();
    this.#settle({
      state: "completed", boundaryViolation: true, currentLine: null,
      message: `Boundary warning: the drone tried to leave the farm from ${formatPosition(from)} and automatically returned to ${formatPosition(ORIGIN)}. The remaining commands were not executed.`,
    });
    return "completed";
  }

  #finishStopped(): RunOutcome {
    this.#settle({ state: "stopped", currentLine: null, message: `Stopped at ${formatPosition(this.#drone.position)}.` });
    return "stopped";
  }

  /** Ends the run (so run() is accepted again) before announcing the final state. */
  #settle(patch: Partial<Omit<ExecutionSnapshot, "position">>): void {
    this.#abort = null;
    this.#publish(patch);
  }

  #publish(patch: Partial<Omit<ExecutionSnapshot, "position">>): void {
    this.#snapshot = { ...this.#snapshot, ...patch, position: this.#drone.position };
    this.#listeners.forEach(listener => listener());
  }
}

