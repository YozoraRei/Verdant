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

export type PythonExecutionState = "idle" | "loading" | "running" | "paused" | "completed" | "stopped" | "error";
export type PythonExecutionIssue = Readonly<{ line: number | null; message: string }>;
export type PythonExecutionSnapshot = Readonly<{
  state: PythonExecutionState;
  position: Position;
  message: string | null;
  errors: readonly PythonExecutionIssue[];
  currentLine: number | null;
  output: readonly string[];
  /** Game API actions that finished successfully in the current/last Run (queries are not counted). */
  actionsCompleted: number;
}>;
export type PythonRunOutcome = "busy" | "completed" | "stopped" | "error";

/** Lifecycle of the Python interpreter itself. Independent of whether a program is running. */
export type PythonRuntimeStatus = "not-loaded" | "loading" | "ready" | "error";
export type PythonRuntimeSnapshot = Readonly<{ status: PythonRuntimeStatus; error: string | null }>;

type ActiveRun = {
  id: number;
  resolve: (outcome: PythonRunOutcome) => void;
  abortController: AbortController;
  budget: RunBudget;
  pendingControl: SharedArrayBuffer | null;
  /** True once the program has been handed to the worker. */
  started: boolean;
  stopRequested: boolean;
  timedOut: boolean;
  timeout: ReturnType<typeof setTimeout> | null;
  stopTimeout: ReturnType<typeof setTimeout> | null;
  stepControl: SharedArrayBuffer | null;
  stepPaused: boolean;
};

const MAX_RUN_DURATION_MS = 30_000;
const MAX_OUTPUT_LINES = 100;
const STOP_ACK_TIMEOUT_MS = 1_500;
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
  /** Test hook for the worker Stop acknowledgement deadline. */
  stopAckTimeoutMs?: number;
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
  readonly #stopAckTimeoutMs: number;
  readonly #listeners = new Set<() => void>();
  readonly #runtimeListeners = new Set<() => void>();
  #worker: Worker | null = null;
  #loadPromise: Promise<void> | null = null;
  #rejectLoad: ((cause: Error) => void) | null = null;
  /** Bumped by dispose(); a load that belongs to an older generation must not touch any state. */
  #generation = 0;
  #runtime: PythonRuntimeSnapshot = { status: "not-loaded", error: null };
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
    this.core.onCommit(() => this.#publish({}));
    this.#stopAckTimeoutMs = options.stopAckTimeoutMs ?? STOP_ACK_TIMEOUT_MS;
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
      actionsCompleted: 0,
    };
  }

  getRuntimeSnapshot = (): PythonRuntimeSnapshot => this.#runtime;

  subscribeRuntime = (listener: () => void): (() => void) => {
    this.#runtimeListeners.add(listener);
    return () => { this.#runtimeListeners.delete(listener); };
  };

  getSnapshot = (): PythonExecutionSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  get isBusy(): boolean {
    return this.#activeRun !== null;
  }

  run(source: string, options: Readonly<{ stepMode?: boolean }> = {}): Promise<PythonRunOutcome> {
    if (this.#activeRun) return Promise.resolve("busy");

    let resolveRun!: (outcome: PythonRunOutcome) => void;
    const result = new Promise<PythonRunOutcome>(resolve => { resolveRun = resolve; });
    const active: ActiveRun = {
      id: ++this.#nextRunId,
      resolve: resolveRun,
      abortController: new AbortController(),
      budget: new RunBudget(),
      pendingControl: null,
      started: false,
      stopRequested: false,
      timedOut: false,
      timeout: null,
      stopTimeout: null,
      stepControl: options.stepMode ? new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT) : null,
      stepPaused: false,
    };
    this.#activeRun = active;
    const ready = this.#runtime.status === "ready";
    this.#publish({
      state: ready ? "running" : "loading",
      message: ready ? null : "Waiting for Python to finish loading…",
      errors: [],
      currentLine: null,
      output: [],
      actionsCompleted: 0,
    });

    void this.#start(active, source);
    return result;
  }

  /** Waits for the interpreter, then hands the program to the worker. Never rejects. */
  async #start(active: ActiveRun, source: string): Promise<void> {
    try {
      await this.preload();
      if (this.#activeRun !== active) return;
      if (active.stopRequested) {
        this.#finish(active, "stopped", "Program stopped.");
        return;
      }

      this.#publish({ state: "running", message: null });
      active.started = true;
      active.timeout = setTimeout(() => {
        active.timedOut = true;
        active.stopRequested = true; // a timeout is a Stop: no later reply may resurrect the worker
        this.#interruptRun(active);
      }, MAX_RUN_DURATION_MS);

      this.#worker!.postMessage({
        type: "run", runId: active.id, source, manifest: this.core.registry.pythonManifest(), stepControl: active.stepControl,
      } satisfies PythonWorkerInbound);
    } catch (cause) {
      this.#finish(active, "error", cause instanceof Error ? cause.message : String(cause));
    }
  }

  /** Starts a stepped Run, or resumes it for exactly one more Game API call. */
  step(source?: string): void {
    const active = this.#activeRun;
    if (!active) {
      if (source !== undefined) void this.run(source, { stepMode: true });
      return;
    }
    if (!active.stepControl || !active.stepPaused || active.stopRequested) return;
    active.stepPaused = false;
    const gate = new Int32Array(active.stepControl);
    Atomics.store(gate, 0, 1);
    Atomics.notify(gate, 0);
    this.#publish({ state: "running", message: "Running next Game API call…" });
  }

  stop(): void {
    const active = this.#activeRun;
    if (!active || active.stopRequested) return;
    active.stopRequested = true;
    this.#interruptRun(active);
    if (!active.started) this.#finish(active, "stopped", "Program stopped.");
    else this.#scheduleStopRecovery(active);
  }

  /**
   * Starts loading Pyodide in the background. Safe to call any number of times: concurrent and
   * repeated calls share one load, a ready runtime resolves immediately, and a failed load can be
   * retried by calling it again.
   */
  preload(): Promise<void> {
    if (this.#worker && this.#interrupt) return Promise.resolve();
    if (this.#loadPromise) return this.#loadPromise;
    const generation = this.#generation;
    this.#setRuntime("loading", null);
    const promise = this.#load(generation);
    this.#loadPromise = promise;
    return promise;
  }

  /**
   * Releases the worker. Unlike stop(), this throws away the loaded interpreter; it is for leaving
   * the game. The controller stays usable: a later preload()/run() loads a fresh worker.
   */
  dispose(): void {
    const active = this.#activeRun;
    if (active) {
      active.stopRequested = true;
      this.#interruptRun(active);
      this.#finish(active, "stopped", "Python runtime disposed.");
    }
    this.#generation += 1;
    this.#rejectLoad?.(new Error("Python runtime disposed."));
    this.#rejectLoad = null;
    this.#teardownWorker();
    this.#loadPromise = null;
    this.#setRuntime("not-loaded", null);
  }

  async #load(generation: number): Promise<void> {
    const superseded = () => generation !== this.#generation;
    try {
      const environment = this.#readEnvironment();
      if (!(environment.crossOriginIsolated && environment.sharedArrayBuffer)) {
        const headers = await this.#probeHeaders();
        throw new Error(formatIsolationError(diagnoseIsolation({ ...environment, headers })));
      }
      if (superseded()) throw new Error("Python runtime disposed.");
      if (environment.mode === "development") console.info("[verdant] Python runtime environment", environment);

      const worker = this.#workerFactory();
      this.#worker = worker;
      await new Promise<void>((resolve, reject) => {
        this.#rejectLoad = reject;
        worker.addEventListener("message", (event: MessageEvent<PythonWorkerOutbound>) => {
          if (this.#worker !== worker) return;
          const message = event.data;
          if (message.type === "ready") {
            this.#interrupt = new Int32Array(message.interruptBuffer);
            this.#rejectLoad = null;
            resolve();
          } else if (message.type === "initialization-error") {
            reject(new Error(message.message));
          } else {
            this.#onRunMessage(message);
          }
        });
        worker.addEventListener("error", (event: ErrorEvent) => {
          if (this.#worker !== worker) return;
          const error = new Error(event.message
            ? `Python worker failed: ${event.message}`
            : "Python worker failed to start. Check the browser console and the Network tab for the worker script and Pyodide files.");
          if (this.#interrupt === null) reject(error);
          else this.#onWorkerCrash(error);
        });
        worker.postMessage({ type: "initialize" } satisfies PythonWorkerInbound);
      });
      if (superseded()) throw new Error("Python runtime disposed.");
      this.#setRuntime("ready", null);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      if (!superseded()) {
        this.#teardownWorker();
        this.#loadPromise = null;
        this.#setRuntime("error", error.message);
      }
      throw error;
    }
  }

  #teardownWorker(): void {
    this.#worker?.terminate();
    this.#worker = null;
    this.#interrupt = null;
  }

  /** The worker died after it was ready. State lives on the main thread, so nothing is rolled back. */
  #onWorkerCrash(error: Error): void {
    this.#teardownWorker();
    this.#loadPromise = null;
    this.#setRuntime("error", error.message);
    const active = this.#activeRun;
    if (active) {
      active.stopRequested = true;
      active.abortController.abort();
      this.#finish(active, "error", error.message);
    }
  }

  #setRuntime(status: PythonRuntimeStatus, error: string | null): void {
    if (this.#runtime.status === status && this.#runtime.error === error) return;
    this.#runtime = { status, error };
    this.#runtimeListeners.forEach(listener => listener());
  }

  #onRunMessage(message: Exclude<PythonWorkerOutbound, { type: "ready" | "initialization-error" }>): void {
    const active = this.#activeRun;
    if (!active || message.runId !== active.id) return;

    switch (message.type) {
      case "call":
        void this.#handleCall(active, message);
        break;
      case "step-paused":\n        if (active.stepControl && !active.stopRequested) {\n          active.stepPaused = true;\n          this.#publish({ state: "paused", message: "Paused after one Game API call. Press Step to continue." });\n        }\n        break;\n      case "stdout": {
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
  }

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
      const isAction = this.core.registry.get(message.name)?.kind === "action";
      // GameCore commits an action before animating it. animation_failed therefore
      // still counts as a completed game-state action even though its visual failed.
      const actionCommitted = response.ok || (!response.ok && response.error.code === "animation_failed");
      if (isAction && actionCommitted) {
        this.#publish({ actionsCompleted: this.#snapshot.actionsCompleted + 1 });
      } else {
        this.#publish({});
      }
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

mport { GameCore, RunBudget } from "../api/game-core.ts";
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

export type PythonExecutionState = "idle" | "loading" | "running" | "paused" | "completed" | "stopped" | "error";
export type PythonExecutionIssue = Readonly<{ line: number | null; message: string }>;
export type PythonExecutionSnapshot = Readonly<{
  state: PythonExecutionState;
  position: Position;
  message: string | null;
  errors: readonly PythonExecutionIssue[];
  currentLine: number | null;
  output: readonly string[];
  /** Game API actions that finished successfully in the current/last Run (queries are not counted). */
  actionsCompleted: number;
}>;
export type PythonRunOutcome = "busy" | "completed" | "stopped" | "error";

/** Lifecycle of the Python interpreter itself. Independent of whether a program is running. */
export type PythonRuntimeStatus = "not-loaded" | "loading" | "ready" | "error";
export type PythonRuntimeSnapshot = Readonly<{ status: PythonRuntimeStatus; error: string | null }>;

type ActiveRun = {
  id: number;
  resolve: (outcome: PythonRunOutcome) => void;
  abortController: AbortController;
  budget: RunBudget;
  pendingControl: SharedArrayBuffer | null;
  /** True once the program has been handed to the worker. */
  started: boolean;
  stopRequested: boolean;
  timedOut: boolean;
  timeout: ReturnType<typeof setTimeout> | null;
  stopTimeout: ReturnType<typeof setTimeout> | null;
  stepControl: SharedArrayBuffer | null;
  stepPaused: boolean;
};

const MAX_RUN_DURATION_MS = 30_000;
const MAX_OUTPUT_LINES = 100;
const STOP_ACK_TIMEOUT_MS = 1_500;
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
  /** Test hook for the worker Stop acknowledgement deadline. */
  stopAckTimeoutMs?: number;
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
  readonly #stopAckTimeoutMs: number;
  readonly #listeners = new Set<() => void>();
  readonly #runtimeListeners = new Set<() => void>();
  #worker: Worker | null = null;
  #loadPromise: Promise<void> | null = null;
  #rejectLoad: ((cause: Error) => void) | null = null;
  /** Bumped by dispose(); a load that belongs to an older generation must not touch any state. */
  #generation = 0;
  #runtime: PythonRuntimeSnapshot = { status: "not-loaded", error: null };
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
    this.core.onCommit(() => this.#publish({}));
    this.#stopAckTimeoutMs = options.stopAckTimeoutMs ?? STOP_ACK_TIMEOUT_MS;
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
      actionsCompleted: 0,
    };
  }

  getRuntimeSnapshot = (): PythonRuntimeSnapshot => this.#runtime;

  subscribeRuntime = (listener: () => void): (() => void) => {
    this.#runtimeListeners.add(listener);
    return () => { this.#runtimeListeners.delete(listener); };
  };

  getSnapshot = (): PythonExecutionSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  get isBusy(): boolean {
    return this.#activeRun !== null;
  }

  run(source: string, options: Readonly<{ stepMode?: boolean }> = {}): Promise<PythonRunOutcome> {
    if (this.#activeRun) return Promise.resolve("busy");

    let resolveRun!: (outcome: PythonRunOutcome) => void;
    const result = new Promise<PythonRunOutcome>(resolve => { resolveRun = resolve; });
    const active: ActiveRun = {
      id: ++this.#nextRunId,
      resolve: resolveRun,
      abortController: new AbortController(),
      budget: new RunBudget(),
      pendingControl: null,
      started: false,
      stopRequested: false,
      timedOut: false,
      timeout: null,
      stopTimeout: null,
      stepControl: options.stepMode ? new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT) : null,
      stepPaused: false,
    };
    this.#activeRun = active;
    const ready = this.#runtime.status === "ready";
    this.#publish({
      state: ready ? "running" : "loading",
      message: ready ? null : "Waiting for Python to finish loading…",
      errors: [],
      currentLine: null,
      output: [],
      actionsCompleted: 0,
    });

    void this.#start(active, source);
    return result;
  }

  /** Waits for the interpreter, then hands the program to the worker. Never rejects. */
  async #start(active: ActiveRun, source: string): Promise<void> {
    try {
      await this.preload();
      if (this.#activeRun !== active) return;
      if (active.stopRequested) {
        this.#finish(active, "stopped", "Program stopped.");
        return;
      }

      this.#publish({ state: "running", message: null });
      active.started = true;
      active.timeout = setTimeout(() => {
        active.timedOut = true;
        active.stopRequested = true; // a timeout is a Stop: no later reply may resurrect the worker
        this.#interruptRun(active);
      }, MAX_RUN_DURATION_MS);

      this.#worker!.postMessage({
        type: "run", runId: active.id, source, manifest: this.core.registry.pythonManifest(), stepControl: active.stepControl,
      } satisfies PythonWorkerInbound);
    } catch (cause) {
      this.#finish(active, "error", cause instanceof Error ? cause.message : String(cause));
    }
  }

  /** Starts a stepped Run, or resumes it for exactly one more Game API call. */
  step(source?: string): void {
    const active = this.#activeRun;
    if (!active) {
      if (source !== undefined) void this.run(source, { stepMode: true });
      return;
    }
    if (!active.stepControl || !active.stepPaused || active.stopRequested) return;
    active.stepPaused = false;
    const gate = new Int32Array(active.stepControl);
    Atomics.store(gate, 0, 1);
    Atomics.notify(gate, 0);
    this.#publish({ state: "running", message: "Running next Game API call…" });
  }

  stop(): void {
    const active = this.#activeRun;
    if (!active || active.stopRequested) return;
    active.stopRequested = true;
    this.#interruptRun(active);
    if (!active.started) this.#finish(active, "stopped", "Program stopped.");
    else this.#scheduleStopRecovery(active);
  }

  /**
   * Starts loading Pyodide in the background. Safe to call any number of times: concurrent and
   * repeated calls share one load, a ready runtime resolves immediately, and a failed load can be
   * retried by calling it again.
   */
  preload(): Promise<void> {
    if (this.#worker && this.#interrupt) return Promise.resolve();
    if (this.#loadPromise) return this.#loadPromise;
    const generation = this.#generation;
    this.#setRuntime("loading", null);
    const promise = this.#load(generation);
    this.#loadPromise = promise;
    return promise;
  }

  /**
   * Releases the worker. Unlike stop(), this throws away the loaded interpreter; it is for leaving
   * the game. The controller stays usable: a later preload()/run() loads a fresh worker.
   */
  dispose(): void {
    const active = this.#activeRun;
    if (active) {
      active.stopRequested = true;
      this.#interruptRun(active);
      this.#finish(active, "stopped", "Python runtime disposed.");
    }
    this.#generation += 1;
    this.#rejectLoad?.(new Error("Python runtime disposed."));
    this.#rejectLoad = null;
    this.#teardownWorker();
    this.#loadPromise = null;
    this.#setRuntime("not-loaded", null);
  }

  async #load(generation: number): Promise<void> {
    const superseded = () => generation !== this.#generation;
    try {
      const environment = this.#readEnvironment();
      if (!(environment.crossOriginIsolated && environment.sharedArrayBuffer)) {
        const headers = await this.#probeHeaders();
        throw new Error(formatIsolationError(diagnoseIsolation({ ...environment, headers })));
      }
      if (superseded()) throw new Error("Python runtime disposed.");
      if (environment.mode === "development") console.info("[verdant] Python runtime environment", environment);

      const worker = this.#workerFactory();
      this.#worker = worker;
      await new Promise<void>((resolve, reject) => {
        this.#rejectLoad = reject;
        worker.addEventListener("message", (event: MessageEvent<PythonWorkerOutbound>) => {
          if (this.#worker !== worker) return;
          const message = event.data;
          if (message.type === "ready") {
            this.#interrupt = new Int32Array(message.interruptBuffer);
            this.#rejectLoad = null;
            resolve();
          } else if (message.type === "initialization-error") {
            reject(new Error(message.message));
          } else {
            this.#onRunMessage(message);
          }
        });
        worker.addEventListener("error", (event: ErrorEvent) => {
          if (this.#worker !== worker) return;
          const error = new Error(event.message
            ? `Python worker failed: ${event.message}`
            : "Python worker failed to start. Check the browser console and the Network tab for the worker script and Pyodide files.");
          if (this.#interrupt === null) reject(error);
          else this.#onWorkerCrash(error);
        });
        worker.postMessage({ type: "initialize" } satisfies PythonWorkerInbound);
      });
      if (superseded()) throw new Error("Python runtime disposed.");
      this.#setRuntime("ready", null);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      if (!superseded()) {
        this.#teardownWorker();
        this.#loadPromise = null;
        this.#setRuntime("error", error.message);
      }
      throw error;
    }
  }

  #teardownWorker(): void {
    this.#worker?.terminate();
    this.#worker = null;
    this.#interrupt = null;
  }

  /** The worker died after it was ready. State lives on the main thread, so nothing is rolled back. */
  #onWorkerCrash(error: Error): void {
    this.#teardownWorker();
    this.#loadPromise = null;
    this.#setRuntime("error", error.message);
    const active = this.#activeRun;
    if (active) {
      active.stopRequested = true;
      active.abortController.abort();
      this.#finish(active, "error", error.message);
    }
  }

  #setRuntime(status: PythonRuntimeStatus, error: string | null): void {
    if (this.#runtime.status === status && this.#runtime.error === error) return;
    this.#runtime = { status, error };
    this.#runtimeListeners.forEach(listener => listener());
  }

  #onRunMessage(message: Exclude<PythonWorkerOutbound, { type: "ready" | "initialization-error" }>): void {
    const active = this.#activeRun;
    if (!active || message.runId !== active.id) return;

    switch (message.type) {
      case "call":
        void this.#handleCall(active, message);
        break;
      case "step-paused":\n        if (active.stepControl && !active.stopRequested) {\n          active.stepPaused = true;\n          this.#publish({ state: "paused", message: "Paused after one Game API call. Press Step to continue." });\n        }\n        break;\n      case "stdout": {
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
  }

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
      const isAction = this.core.registry.get(message.name)?.kind === "action";
      // GameCore commits an action before animating it. animation_failed therefore
      // still counts as a completed game-state action even though its visual failed.
      const actionCommitted = response.ok || (!response.ok && response.error.code === "animation_failed");
      if (isAction && actionCommitted) {
        this.#publish({ actionsCompleted: this.#snapshot.actionsCompleted + 1 });
      } else {
        this.#publish({});
      }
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

  #scheduleStopRecovery(active: ActiveRun): void {\n    if (active.stopTimeout !== null) return;\n    active.stopTimeout = setTimeout(() => {\n      if (this.#activeRun !== active || !active.stopRequested) return;\n      // A worker that does not acknowledge Stop is no longer safe to reuse. Terminate it;\n      // the next Run will transparently initialize a fresh Pyodide worker.\n      this.#generation += 1;\n      this.#rejectLoad?.(new Error("Python worker was restarted after an unresponsive Stop."));\n      this.#rejectLoad = null;\n      this.#teardownWorker();\n      this.#loadPromise = null;\n      this.#setRuntime("not-loaded", null);\n      this.#finish(active, active.timedOut ? "error" : "stopped", active.timedOut ? "Execution time limit exceeded (30 seconds). Python runtime was restarted." : "Program stopped. Python runtime was restarted after it did not acknowledge Stop.");\n    }, this.#stopAckTimeoutMs);\n  }\n\n  #scheduleStopRecovery(active: ActiveRun): void {
    if (active.stopTimeout !== null) return;
    active.stopTimeout = setTimeout(() => {
      if (this.#activeRun !== active || !active.stopRequested) return;
      // A worker that does not acknowledge Stop is no longer safe to reuse.
      this.#generation += 1;
      this.#rejectLoad?.(new Error("Python worker was restarted after an unresponsive Stop."));
      this.#rejectLoad = null;
      this.#teardownWorker();
      this.#loadPromise = null;
      this.#setRuntime("not-loaded", null);
      this.#finish(active, active.timedOut ? "error" : "stopped", active.timedOut
        ? "Execution time limit exceeded (30 seconds). Python runtime was restarted."
        : "Program stopped. Python runtime was restarted after it did not acknowledge Stop.");
    }, this.#stopAckTimeoutMs);
  }

  #finish(active: ActiveRun, outcome: Exclude<PythonRunOutcome, "busy">, message: string, line: number | null = null): void {
    if (this.#activeRun !== active) return;
    if (active.timeout !== null) clearTimeout(active.timeout);\n    if (active.stopTimeout !== null) clearTimeout(active.stopTimeout);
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
