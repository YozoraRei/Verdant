import { GameCore, RunBudget } from "../api/game-core.ts";
import { toGameAnimator, type EffectAnimator } from "../api/game-animator.ts";
import { createDefaultRegistry } from "../api/definitions.ts";
import type { GameApiRegistry } from "../api/registry.ts";
import type { DroneController } from "../drone/drone-controller.ts";
import type { Position } from "../drone/drone-state.ts";
import { FarmState } from "../farm/farm-state.ts";
import { ProgressionState } from "../progression/progression-state.ts";
import {
  diagnoseIsolation, formatIsolationError, probeDocumentHeaders, readIsolationEnvironment,
  type DocumentIsolationHeaders, type IsolationEnvironment,
} from "./isolation-diagnostics.ts";
import type { PythonWorkerInbound, PythonWorkerOutbound } from "./python-runtime-protocol.ts";
import { signalRpcStopped, writeRpcResponse } from "./rpc-channel.ts";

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
  budget: RunBudget;
  pendingControl: SharedArrayBuffer | null;
  stopRequested: boolean;
  timedOut: boolean;
  timeout: ReturnType<typeof setTimeout> | null;
};

const MAX_RUN_DURATION_MS = 30_000;
const MAX_OUTPUT_LINES = 100;
const INTERRUPT_SIGNAL = 2;

type EnvironmentReader = () => Omit<IsolationEnvironment, "headers">;

export type PythonRuntimeOptions = Readonly<{
  drone: DroneController;
  animator: EffectAnimator;
  /** Persistent farm/progression. Created when omitted; pass them in to share with the UI. */
  farm?: FarmState;
  progression?: ProgressionState;
  registry?: GameApiRegistry;
  workerFactory?: () => Worker;
  /** Test hook: overrides only the crossOriginIsolated flag. */
  isCrossOriginIsolated?: () => boolean;
  /** Test hook: overrides the whole environment reading. */
  readEnvironment?: EnvironmentReader;
  /** Test hook: how to read the document's COOP/COEP headers when isolation is missing. */
  probeHeaders?: () => Promise<DocumentIsolationHeaders | null>;
}>;

function defaultMode(): IsolationEnvironment["mode"] {
  const mode = (import.meta as { env?: { MODE?: string } }).env?.MODE;
  return mode === "development" || mode === "production" ? mode : "test";
}

/**
 * Bridges the Pyodide worker to Game Core. Python calls are synchronous; the worker blocks on a
 * SharedArrayBuffer while Game Core checks, commits and animates the action, then replies.
 * Farm, drone and progression state live here (outside the worker) and survive between Runs.
 */
export class PythonRuntimeController {
  readonly core: GameCore;
  readonly #workerFactory: () => Worker;
  readonly #readEnvironment: EnvironmentReader;
  readonly #probeHeaders: () => Promise<DocumentIsolationHeaders | null>;
  readonly #listeners = new Set<() => void>();
  readonly #unsubscribeCommit: () => void;
  #worker: Worker | null = null;
  #readyPromise: Promise<void> | null = null;
  #readyResolve: (() => void) | null = null;
  #readyReject: ((cause: Error) => void) | null = null;
  #interrupt: Int32Array | null = null;
  #activeRun: ActiveRun | null = null;
  #nextRunId = 0;
  #snapshot: PythonExecutionSnapshot;

  constructor(options: PythonRuntimeOptions) {
    const { drone, animator } = options;
    this.core = new GameCore({
      drone,
      farm: options.farm ?? new FarmState(drone.bounds),
      progression: options.progression ?? new ProgressionState(),
      registry: options.registry ?? createDefaultRegistry(),
      animator: toGameAnimator(animator),
    });
    this.#unsubscribeCommit = this.core.onCommit(() => this.#publish({}));
    this.#workerFactory = options.workerFactory ?? (() => new Worker(
      new URL("../../workers/python-runtime.worker.ts", import.meta.url),
      { type: "module", name: "verdant-python" },
    ));
    const isolated = options.isCrossOriginIsolated;
    this.#readEnvironment = options.readEnvironment ?? (() => {
      const env = readIsolationEnvironment(globalThis, defaultMode());
      return isolated ? { ...env, crossOriginIsolated: isolated() } : env;
    });
    this.#probeHeaders = options.probeHeaders ?? (() =>
      typeof fetch === "function" && typeof location !== "undefined"
        ? probeDocumentHeaders(fetch, location.href)
        : Promise.resolve(null));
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
      budget: new RunBudget(),
      pendingControl: null,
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
        active.stopRequested = true; // a timeout is a Stop: no later reply may resurrect the worker
        this.#interruptRun(active);
      }, MAX_RUN_DURATION_MS);

      this.#worker!.postMessage({
        type: "run", runId: active.id, source, manifest: this.core.registry.pythonManifest(),
      } satisfies PythonWorkerInbound);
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
    this.#unsubscribeCommit();
    this.#readyReject?.(new Error("Python runtime disposed."));
    this.#worker?.terminate();
    this.#worker = null;
    this.#interrupt = null;
    this.#readyPromise = null;
    this.#readyResolve = null;
    this.#readyReject = null;
  }

  async #ensureWorker(): Promise<void> {
    if (this.#interrupt) return;
    if (this.#readyPromise) return this.#readyPromise;

    const environment = this.#readEnvironment();
    if (!(environment.crossOriginIsolated && environment.sharedArrayBuffer)) {
      const headers = await this.#probeHeaders();
      throw new Error(formatIsolationError(diagnoseIsolation({ ...environment, headers })));
    }
    if (environment.mode === "development") console.info("[verdant] Python runtime environment", environment);

    if (this.#readyPromise) return this.#readyPromise;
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
      this.#failInitialization(new Error(message.message));
      return;
    }

    const active = this.#activeRun;
    if (!active || message.runId !== active.id) return;

    switch (message.type) {
      case "call":
        void this.#handleCall(active, message);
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
          : message.message, message.line);
        break;
    }
  };

  #failInitialization(error: Error): void {
    this.#readyReject?.(error);
    this.#readyResolve = null;
    this.#readyReject = null;
    this.#readyPromise = null;
    this.#worker?.terminate();
    this.#worker = null;
    this.#interrupt = null;
  }

  #onWorkerError = (event: ErrorEvent): void => {
    const error = new Error(event.message
      ? `Python worker failed: ${event.message}`
      : "Python worker failed to start. Check the browser console and the Network tab for the worker script and Pyodide files.");
    this.#failInitialization(error);
    const active = this.#activeRun;
    if (active) {
      active.stopRequested = true;
      active.abortController.abort();
      this.#finish(active, "error", error.message);
    }
  };

  async #handleCall(active: ActiveRun, message: Extract<PythonWorkerOutbound, { type: "call" }>): Promise<void> {
    const control = message.control;
    if (this.#activeRun !== active || active.stopRequested) {
      signalRpcStopped(control);
      return;
    }

    active.pendingControl = control;
    try {
      const response = await this.core.call(message.name, message.args, {
        signal: active.abortController.signal,
        budget: active.budget,
      });
      this.#publish({});
      if (active.stopRequested) signalRpcStopped(control);
      else writeRpcResponse(control, response);
    } finally {
      if (active.pendingControl === control) active.pendingControl = null;
    }
  }

  #interruptRun(active: ActiveRun): void {
    active.abortController.abort();
    if (active.pendingControl) signalRpcStopped(active.pendingControl);
    if (this.#interrupt) {
      Atomics.store(this.#interrupt, 0, INTERRUPT_SIGNAL);
      Atomics.notify(this.#interrupt, 0);
    }
  }

  #finish(active: ActiveRun, outcome: Exclude<PythonRunOutcome, "busy">, message: string, line: number | null = null): void {
    if (this.#activeRun !== active) return;
    if (active.timeout !== null) clearTimeout(active.timeout);
    this.#activeRun = null;
    const state = outcome === "completed" ? "completed" : outcome === "stopped" ? "stopped" : "error";
    const lineMatch = message.match(/line ([0-9]+)/i);
    const errors = outcome === "error"
      ? [{ line: line ?? (lineMatch ? Number(lineMatch[1]) : null), message }]
      : [];
    this.#publish({ state, message, errors, currentLine: null });
    active.resolve(outcome);
  }

  #publish(patch: Partial<Omit<PythonExecutionSnapshot, "position">> & { position?: Position }): void {
    this.#snapshot = { ...this.#snapshot, ...patch, position: patch.position ?? this.core.drone.position };
    this.#listeners.forEach(listener => listener());
  }
}
