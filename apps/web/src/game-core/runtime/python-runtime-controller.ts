import type { DroneAnimator } from "./execution-controller.ts";
import type { DroneController } from "../drone/drone-controller.ts";
import type { Direction, Position } from "../drone/drone-state.ts";
import type { PythonWorkerInbound, PythonWorkerOutbound } from "./python-runtime-protocol.ts";

export type PythonExecutionState = "idle" | "loading" | "running" | "completed" | "stopped" | "error";
export type PythonExecutionIssue = Readonly<{ line: number | null; message: string }>;
export type PythonExecutionSnapshot = Readonly<{
  state: PythonExecutionState;
  position: Position;
  message: string | null;
  errors: readonly PythonExecutionIssue[];
  currentLine: number | null;
  output: readonly string[];
}>;
export type PythonRunOutcome = "busy" | "completed" | "stopped" | "error";

type ActiveRun = {
  id: number;
  resolve: (outcome: PythonRunOutcome) => void;
  abortController: AbortController;
  pendingControl: Int32Array | null;
  actionCount: number;
  stopRequested: boolean;
  timedOut: boolean;
  timeout: ReturnType<typeof setTimeout> | null;
};

const MAX_ACTIONS_PER_RUN = 500;
const MAX_RUN_DURATION_MS = 30_000;
const MAX_OUTPUT_LINES = 100;
const INTERRUPT_SIGNAL = 2;

export type PythonRuntimeOptions = Readonly<{
  drone: DroneController;
  animator: DroneAnimator;
  workerFactory?: () => Worker;
  isCrossOriginIsolated?: () => boolean;
}>;

/**
 * Owns the persistent farm-side state and the Pyodide worker bridge.
 * Python calls are synchronous; the worker waits on SharedArrayBuffer while
 * the main thread completes the matching animation before replying.
 */
export class PythonRuntimeController {
  readonly #drone: DroneController;
  readonly #animator: DroneAnimator;
  readonly #workerFactory: () => Worker;
  readonly #isCrossOriginIsolated: () => boolean;
  readonly #listeners = new Set<() => void>();
  #worker: Worker | null = null;
  #readyPromise: Promise<void> | null = null;
  #readyResolve: (() => void) | null = null;
  #readyReject: ((cause: Error) => void) | null = null;
  #interrupt: Int32Array | null = null;
  #activeRun: ActiveRun | null = null;
  #nextRunId = 0;
  #snapshot: PythonExecutionSnapshot;

  constructor({ drone, animator, workerFactory, isCrossOriginIsolated }: PythonRuntimeOptions) {
    this.#drone = drone;
    this.#animator = animator;
    this.#workerFactory = workerFactory ?? (() => new Worker(
      new URL("../../workers/python-runtime.worker.ts", import.meta.url),
      { type: "module", name: "verdant-python" },
    ));
    this.#isCrossOriginIsolated = isCrossOriginIsolated ?? (() => globalThis.crossOriginIsolated === true);
    this.#snapshot = {
      state: "idle",
      position: drone.position,
      message: null,
      errors: [],
      currentLine: null,
      output: [],
    };
  }

  getSnapshot = (): PythonExecutionSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  get isBusy(): boolean {
    return this.#activeRun !== null;
  }

  async run(source: string): Promise<PythonRunOutcome> {
    if (this.#activeRun) return "busy";

    let resolveRun!: (outcome: PythonRunOutcome) => void;
    const result = new Promise<PythonRunOutcome>(resolve => { resolveRun = resolve; });
    const active: ActiveRun = {
      id: ++this.#nextRunId,
      resolve: resolveRun,
      abortController: new AbortController(),
      pendingControl: null,
      actionCount: 0,
      stopRequested: false,
      timedOut: false,
      timeout: null,
    };
    this.#activeRun = active;
    this.#publish({
      state: "loading",
      message: "Loading Python runtime…",
      errors: [],
      currentLine: null,
      output: [],
    });

    try {
      await this.#ensureWorker();
      if (this.#activeRun !== active) return result;
      if (active.stopRequested) {
        this.#finish(active, "stopped", "Program stopped.");
        return result;
      }

      this.#publish({ state: "running", message: null });
      active.timeout = setTimeout(() => {
        active.timedOut = true;
        this.#interruptRun(active);
      }, MAX_RUN_DURATION_MS);

      this.#worker!.postMessage({ type: "run", runId: active.id, source } satisfies PythonWorkerInbound);
    } catch (cause) {
      this.#finish(active, "error", cause instanceof Error ? cause.message : String(cause));
    }
    return result;
  }

  stop(): void {
    const active = this.#activeRun;
    if (!active) return;
    active.stopRequested = true;
    this.#interruptRun(active);
  }

  dispose(): void {
    const active = this.#activeRun;
    if (active) {
      active.stopRequested = true;
      this.#interruptRun(active);
      this.#finish(active, "stopped", "Python runtime disposed.");
    }
    this.#readyReject?.(new Error("Python runtime disposed."));
    this.#worker?.terminate();
    this.#worker = null;
    this.#interrupt = null;
    this.#readyPromise = null;
    this.#readyResolve = null;
    this.#readyReject = null;
  }

  #ensureWorker(): Promise<void> {
    if (this.#interrupt) return Promise.resolve();
    if (this.#readyPromise) return this.#readyPromise;

    if (typeof SharedArrayBuffer === "undefined" || !this.#isCrossOriginIsolated()) {
      return Promise.reject(new Error(
        "Python runtime needs cross-origin isolation. Serve Verdant with Cross-Origin-Opener-Policy: same-origin and Cross-Origin-Embedder-Policy: require-corp.",
      ));
    }

    const worker = this.#workerFactory();
    this.#worker = worker;
    this.#readyPromise = new Promise<void>((resolve, reject) => {
      this.#readyResolve = resolve;
      this.#readyReject = reject;
    });
    worker.addEventListener("message", this.#onWorkerMessage);
    worker.addEventListener("error", this.#onWorkerError);
    worker.postMessage({ type: "initialize" } satisfies PythonWorkerInbound);
    return this.#readyPromise;
  }

  #onWorkerMessage = (event: MessageEvent<PythonWorkerOutbound>): void => {
    const message = event.data;
    if (message.type === "ready") {
      this.#interrupt = new Int32Array(message.interruptBuffer);
      this.#readyResolve?.();
      this.#readyResolve = null;
      this.#readyReject = null;
      return;
    }
    if (message.type === "initialization-error") {
      const error = new Error(message.message);
      this.#readyReject?.(error);
      this.#readyResolve = null;
      this.#readyReject = null;
      this.#readyPromise = null;
      this.#worker?.terminate();
      this.#worker = null;
      return;
    }

    const active = this.#activeRun;
    if (!active || message.runId !== active.id) return;

    switch (message.type) {
      case "action":
        void this.#handleAction(active, message.control, message.action.direction);
        break;
      case "stdout": {
        const output = [...this.#snapshot.output, message.text].slice(-MAX_OUTPUT_LINES);
        this.#publish({ output });
        break;
      }
      case "completed":
        this.#finish(active, "completed", "Program finished.");
        break;
      case "stopped":
        this.#finish(
          active,
          active.timedOut ? "error" : "stopped",
          active.timedOut ? "Execution time limit exceeded (30 seconds)." : "Program stopped.",
        );
        break;
      case "error":
        this.#finish(active, "error", active.timedOut
          ? "Execution time limit exceeded (30 seconds)."
          : message.message);
        break;
    }
  };

  #onWorkerError = (event: ErrorEvent): void => {
    const error = new Error(event.message || "Python worker failed.");
    this.#readyReject?.(error);
    this.#readyResolve = null;
    this.#readyReject = null;
    this.#readyPromise = null;
    this.#worker?.terminate();
    this.#worker = null;
    this.#interrupt = null;
    if (this.#activeRun) {
      this.#activeRun.stopRequested = true;
      this.#activeRun.abortController.abort();
      this.#finish(this.#activeRun, "error", error.message);
    }
  };

  async #handleAction(active: ActiveRun, buffer: SharedArrayBuffer, direction: Direction): Promise<void> {
    const control = new Int32Array(buffer);
    if (this.#activeRun !== active || active.stopRequested) {
      this.#reply(control, -1, 0);
      return;
    }
    if (active.actionCount >= MAX_ACTIONS_PER_RUN) {
      this.#reply(control, -2, 1);
      return;
    }

    active.actionCount += 1;
    active.pendingControl = control;
    try {
      const move = this.#drone.tryMove(direction);
      this.#publish({ position: this.#drone.position });
      await this.#animator.moveTo(move.to, 400, active.abortController.signal, { wrapped: move.wrapped });
      if (active.stopRequested) this.#reply(control, -1, 0);
      else this.#reply(control, 1, 1);
    } catch (cause) {
      this.#reply(control, -2, 0);
      this.#publish({
        message: cause instanceof Error ? cause.message : String(cause),
      });
    } finally {
      if (active.pendingControl === control) active.pendingControl = null;
    }
  }

  #interruptRun(active: ActiveRun): void {
    active.abortController.abort();
    if (active.pendingControl) this.#reply(active.pendingControl, -1, 0);
    if (this.#interrupt) {
      Atomics.store(this.#interrupt, 0, INTERRUPT_SIGNAL);
      Atomics.notify(this.#interrupt, 0);
    }
  }

  #reply(control: Int32Array, status: number, value: number): void {
    Atomics.store(control, 1, value);
    Atomics.store(control, 0, status);
    Atomics.notify(control, 0);
  }

  #finish(active: ActiveRun, outcome: Exclude<PythonRunOutcome, "busy">, message: string): void {
    if (this.#activeRun !== active) return;
    if (active.timeout !== null) clearTimeout(active.timeout);
    this.#activeRun = null;
    const state = outcome === "completed" ? "completed" : outcome === "stopped" ? "stopped" : "error";
    const lineMatch = message.match(/line ([0-9]+)/i);
    const errors = outcome === "error"
      ? [{ line: lineMatch ? Number(lineMatch[1]) : null, message }]
      : [];
    this.#publish({ state, message, errors, currentLine: null });
    active.resolve(outcome);
  }

  #publish(patch: Partial<Omit<PythonExecutionSnapshot, "position">> & { position?: Position }): void {
    this.#snapshot = { ...this.#snapshot, ...patch, position: patch.position ?? this.#drone.position };
    this.#listeners.forEach(listener => listener());
  }
}
