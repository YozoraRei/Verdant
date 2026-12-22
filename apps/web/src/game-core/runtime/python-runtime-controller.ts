import { isWorkerMessage } from "./worker-message-guard.ts";
import { GameCore, RunBudget } from "../api/game-core.ts";
import { MAX_DRONES } from "../drone/drone-manager.ts";
import { toGameAnimator, type EffectAnimator } from "../api/game-animator.ts";
import { createDefaultRegistry } from "../api/definitions.ts";
import type { GameApiRegistry } from "../api/registry.ts";
import type { DroneController } from "../drone/drone-controller.ts";
import type { DroneSnapshot } from "../drone/drone-manager.ts";
import type { ApiValue, GameApiResponse } from "../api/api-types.ts";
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
  /** Game API actions committed by all active Drones in the current/last Run (queries are not counted). */
  actionsCompleted: number;
  drones: readonly DroneSnapshot[];
}>;
export type PythonRunOutcome = "busy" | "completed" | "stopped" | "error";

/** Lifecycle of the Python interpreter itself. Independent of whether a program is running. */
export type PythonRuntimeStatus = "not-loaded" | "loading" | "ready" | "error";
export type PythonRuntimeSnapshot = Readonly<{ status: PythonRuntimeStatus; error: string | null; progress: number; stage: string }>;

type ActiveRun = {
  id: number;
  resolve: (outcome: PythonRunOutcome) => void;
  abortController: AbortController;
  budget: RunBudget;
  pendingControl: SharedArrayBuffer | null;
  /** True once the program has been handed to the worker. */
  started: boolean;
  stopRequested: boolean;
  stopTimeout: ReturnType<typeof setTimeout> | null;
  stepControl: SharedArrayBuffer | null;
  stepPaused: boolean;
  cooperative: boolean;
};

type ChildRuntime = {
  id: number;
  runId: number;
  worker: Worker;
  interrupt: Int32Array | null;
  budget: RunBudget;
  abortController: AbortController;
  pendingControl: SharedArrayBuffer | null;
};

const MAX_OUTPUT_LINES = 100;
const STOP_ACK_TIMEOUT_MS = 1_500;
const INTERRUPT_SIGNAL = 2;

function combineAbortSignals(...signals: readonly AbortSignal[]): Readonly<{ signal: AbortSignal; dispose: () => void }> {
  const controller = new AbortController();
  const listeners: Array<Readonly<{ signal: AbortSignal; listener: () => void }>> = [];
  const abort = () => controller.abort();
  for (const signal of signals) {
    if (signal.aborted) {
      abort();
      break;
    }
    signal.addEventListener("abort", abort, { once: true });
    listeners.push({ signal, listener: abort });
  }
  return {
    signal: controller.signal,
    dispose: () => {
      for (const item of listeners) item.signal.removeEventListener("abort", item.listener);
    },
  };
}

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
 * Bridges one shared Pyodide Worker to Game Core. Normal Runs use resumable Python continuations
 * and asynchronous Game Core messages; Step mode retains the legacy blocking RPC path.
 * Farm, the Drone fleet and progression state live here (outside the Worker) and survive between Runs.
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
  #runtime: PythonRuntimeSnapshot = { status: "not-loaded", error: null, progress: 0, stage: "Waiting for Python runtime" };
  #interrupt: Int32Array | null = null;
  #activeRun: ActiveRun | null = null;
  readonly #children = new Map<number, ChildRuntime>();
  readonly #cooperativeBudgets = new Map<number, RunBudget>();
  readonly #cooperativeAbortControllers = new Map<number, AbortController>();
  readonly #cooperativeParentByChild = new Map<number, number>();
  readonly #cooperativeChildrenByParent = new Map<number, Set<number>>();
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
      drones: this.core.drones.snapshots(),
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
    return this.#activeRun !== null || this.#children.size > 0 || this.core.drones.activeChildren().length > 0;
  }

  run(source: string, options: Readonly<{ stepMode?: boolean; modules?: Readonly<Record<string, string>> }> = {}): Promise<PythonRunOutcome> {
    if (this.isBusy) return Promise.resolve("busy");

    let resolveRun!: (outcome: PythonRunOutcome) => void;
    const result = new Promise<PythonRunOutcome>(resolve => { resolveRun = resolve; });
    const cooperative = !options.stepMode;
    this.core.drones.setMaxDrones(MAX_DRONES);
    this.#cooperativeBudgets.clear();
    this.#cooperativeAbortControllers.clear();
    this.#cooperativeParentByChild.clear();
    this.#cooperativeChildrenByParent.clear();
    this.#cooperativeAbortControllers.set(0, new AbortController());
    const active: ActiveRun = {
      id: ++this.#nextRunId,
      resolve: resolveRun,
      abortController: new AbortController(),
      budget: new RunBudget(),
      pendingControl: null,
      started: false,
      stopRequested: false,
      stopTimeout: null,
      stepControl: options.stepMode ? new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT) : null,
      stepPaused: false,
      cooperative,
    };
    this.#activeRun = active;
    this.core.drones.activateRoot();
    this.#publish({});
    const ready = this.#runtime.status === "ready";
    this.#publish({
      state: ready ? "running" : "loading",
      message: ready ? null : "Waiting for Python to finish loading…",
      errors: [],
      currentLine: null,
      output: [],
      actionsCompleted: 0,
    });

    void this.#start(active, source, options.modules ?? {});
    return result;
  }

  /** Waits for the interpreter, then hands the program to the worker. Never rejects. */
  async #start(active: ActiveRun, source: string, modules: Readonly<Record<string, string>>): Promise<void> {
    try {
      await this.preload();
      if (this.#activeRun !== active) return;
      if (active.stopRequested) {
        this.#finish(active, "stopped", "Program stopped.");
        return;
      }

      this.#publish({ state: "running", message: null });
      active.started = true;
      // No automatic wall-clock deadline; users can stop long-running scripts manually.

      this.#worker!.postMessage({
        type: "run", runId: active.id, source, modules, manifest: this.core.registry.pythonManifest(),
        stepControl: active.stepControl, cooperative: active.cooperative,
      } satisfies PythonWorkerInbound);
    } catch (cause) {
      this.#finish(active, "error", cause instanceof Error ? cause.message : String(cause));
    }
  }

  /** Starts a stepped Run, or resumes it for exactly one more Game API call. */
  step(source?: string, modules?: Readonly<Record<string, string>>): void {
    const active = this.#activeRun;
    if (!active) {
      if (source !== undefined) void this.run(source, { stepMode: true, modules });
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
    if (!active) { this.#stopChildren(); return; }
    if (active.stopRequested) return;
    active.stopRequested = true;
    this.#stopChildren();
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
    this.#setRuntime("loading", null, 0, "Starting Python worker");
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
    this.#stopChildren();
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
          if (this.#worker !== worker || !isWorkerMessage(event.data)) return;
          const message = event.data;
          if (message.type === "ready") {
            this.#interrupt = new Int32Array(message.interruptBuffer);
            this.#rejectLoad = null;
            resolve();
          } else if (message.type === "initialization-error") {
            reject(new Error(message.message));
          } else if (message.type === "initialization-progress") {
            this.#setRuntime("loading", null, message.progress, message.stage);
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
      this.#setRuntime("ready", null, 100, "Python runtime ready");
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
    this.#stopChildren();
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

  #setRuntime(
    status: PythonRuntimeStatus,
    error: string | null,
    progress = this.#runtime.progress,
    stage = this.#runtime.stage,
  ): void {
    if (this.#runtime.status === status && this.#runtime.error === error
      && this.#runtime.progress === progress && this.#runtime.stage === stage) return;
    this.#runtime = { status, error, progress, stage };
    this.#runtimeListeners.forEach(listener => listener());
  }

  #onRunMessage(message: Exclude<PythonWorkerOutbound, { type: "ready" | "initialization-error" | "initialization-progress" }>): void {
    const active = this.#activeRun;
    if (!active || message.runId !== active.id) return;

    switch (message.type) {
      case "call":
        void this.#handleCall(active, message);
        break;
      case "cooperative-call":
        void this.#handleCooperativeCall(active, message);
        break;
      case "cooperative-spawn":
        void this.#handleCooperativeSpawn(active, message);
        break;
      case "cooperative-task-finished":
        this.#handleCooperativeTaskFinished(message);
        break;
      case "step-paused":
        if (active.stepControl && !active.stopRequested) {
          active.stepPaused = true;
          this.#publish({ state: "paused", message: "Paused after one Game API call. Press Step to continue." });
        }
        break;
      case "stdout": {
        const output = [...this.#snapshot.output, "[Drone " + (message.droneId ?? 0) + "] " + message.text].slice(-MAX_OUTPUT_LINES);
        this.#publish({ output });
        break;
      }
      case "completed":
        this.#finish(active, active.stopRequested ? "stopped" : "completed", active.stopRequested ? "Program stopped." : "Program finished.");
        break;
      case "stopped":
        this.#finish(active, "stopped", "Program stopped.");
        break;
      case "error":
        if (active.cooperative) this.#stopChildren();
        this.#finish(active, active.stopRequested ? "stopped" : "error", message.message, message.line);
        break;
    }
  }

  async #handleCooperativeCall(
    active: ActiveRun,
    message: Extract<PythonWorkerOutbound, { type: "cooperative-call" }>,
  ): Promise<void> {
    const managed = this.core.drones.get(message.droneId);
    const respond = (response: GameApiResponse) => {
      if (this.#activeRun === active && this.#worker) {
        this.#worker.postMessage({
          type: "cooperative-response", runId: active.id, requestId: message.requestId, response,
        } satisfies PythonWorkerInbound);
      }
    };
    if (this.#activeRun !== active || active.stopRequested || !managed || managed.status !== "running") {
      respond({ ok: false, error: { code: "stopped", message: "Drone task is no longer active." } });
      return;
    }

    const budget = message.droneId === 0
      ? active.budget
      : this.#cooperativeBudgets.get(message.droneId);
    const taskAbort = this.#cooperativeAbortControllers.get(message.droneId);
    if (!budget || !taskAbort || taskAbort.signal.aborted) {
      respond({ ok: false, error: { code: "stopped", message: "Drone task is no longer active." } });
      return;
    }

    const combined = combineAbortSignals(active.abortController.signal, taskAbort.signal);
    try {
      const response = await this.core.call(message.name, message.args, {
        signal: combined.signal,
        budget,
        drone: managed.controller,
        droneId: message.droneId,
      });
      const isAction = this.core.registry.get(message.name)?.kind === "action";
      const actionCommitted = response.ok || (!response.ok && response.error.code === "animation_failed");
      if (isAction && actionCommitted) {
        this.#publish({ actionsCompleted: this.#snapshot.actionsCompleted + 1 });
      } else {
        this.#publish({});
      }
      respond(active.stopRequested || taskAbort.signal.aborted
        ? { ok: false, error: { code: "stopped", message: "Drone task stopped." } }
        : response);
    } catch (cause) {
      respond({
        ok: false,
        error: { code: "internal", message: cause instanceof Error ? cause.message : String(cause) },
      });
    } finally {
      combined.dispose();
    }
  }

  async #handleCooperativeSpawn(
    active: ActiveRun,
    message: Extract<PythonWorkerOutbound, { type: "cooperative-spawn" }>,
  ): Promise<void> {
    const parent = this.core.drones.get(message.parentDroneId);
    const respond = (response: GameApiResponse) => {
      if (this.#activeRun === active && this.#worker) {
        this.#worker.postMessage({
          type: "cooperative-response", runId: active.id, requestId: message.requestId, response,
        } satisfies PythonWorkerInbound);
      }
    };
    if (this.#activeRun !== active || active.stopRequested || !parent || parent.status !== "running") {
      respond({ ok: false, error: { code: "stopped", message: "Parent Drone is no longer active." } });
      return;
    }
    const budget = message.parentDroneId === 0
      ? active.budget
      : this.#cooperativeBudgets.get(message.parentDroneId);
    const taskAbort = this.#cooperativeAbortControllers.get(message.parentDroneId);
    if (!budget || !taskAbort || taskAbort.signal.aborted) {
      respond({ ok: false, error: { code: "stopped", message: "Parent Drone is no longer active." } });
      return;
    }

    const combined = combineAbortSignals(active.abortController.signal, taskAbort.signal);
    try {
      // The Python function object and generator stay inside the shared Pyodide interpreter.
      // Game Core still validates and charges the public spawn_drone action; this placeholder
      // only reserves the logical Drone/controller record on the authoritative main thread.
      const response = await this.core.call("spawn_drone", [
        "__verdant_shared_task__", "{}", "", "[]", "{}", "{}",
      ], {
        signal: combined.signal,
        budget,
        drone: parent.controller,
        droneId: message.parentDroneId,
      });
      if (response.ok && typeof response.value === "number") {
        if (active.stopRequested || taskAbort.signal.aborted) {
          this.core.drones.complete(response.value, null, "Parent Drone stopped.");
        } else {
          this.#cooperativeBudgets.set(response.value, new RunBudget());
          this.#cooperativeAbortControllers.set(response.value, new AbortController());
          this.#cooperativeParentByChild.set(response.value, message.parentDroneId);
          let children = this.#cooperativeChildrenByParent.get(message.parentDroneId);
          if (!children) {
            children = new Set<number>();
            this.#cooperativeChildrenByParent.set(message.parentDroneId, children);
          }
          children.add(response.value);
        }
      }
      if (response.ok && this.core.registry.get("spawn_drone")?.kind === "action") {
        this.#publish({ actionsCompleted: this.#snapshot.actionsCompleted + 1 });
      } else {
        this.#publish({});
      }
      respond(active.stopRequested || taskAbort.signal.aborted
        ? { ok: false, error: { code: "stopped", message: "Parent Drone stopped." } }
        : response);
    } catch (cause) {
      respond({
        ok: false,
        error: { code: "internal", message: cause instanceof Error ? cause.message : String(cause) },
      });
    } finally {
      combined.dispose();
    }
  }

  #handleCooperativeTaskFinished(
    message: Extract<PythonWorkerOutbound, { type: "cooperative-task-finished" }>,
  ): void {
    const taskAbort = this.#cooperativeAbortControllers.get(message.droneId);
    if (message.state !== "completed") {
      taskAbort?.abort(message.error ?? "Drone task stopped.");
      if (message.state === "cancelled") {
        this.#cancelCooperativeDescendants(message.droneId, message.error ?? "Parent Drone stopped.");
      }
    }
    this.#cooperativeAbortControllers.delete(message.droneId);
    const parentId = this.#cooperativeParentByChild.get(message.droneId);
    if (parentId !== undefined) {
      const siblings = this.#cooperativeChildrenByParent.get(parentId);
      siblings?.delete(message.droneId);
      if (siblings?.size === 0) this.#cooperativeChildrenByParent.delete(parentId);
      this.#cooperativeParentByChild.delete(message.droneId);
    }
    if (message.droneId === 0) {
      this.core.drones.deactivateRoot();
      this.#publish({});
      return;
    }
    const managed = this.core.drones.get(message.droneId);
    if (managed?.status === "running") {
      const error = message.state === "failed" ? message.error : message.state === "cancelled" ? message.error ?? "Program stopped." : null;
      this.core.drones.complete(message.droneId, null, error);
      if (message.state === "failed" && error) {
        this.#snapshot = {
          ...this.#snapshot,
          errors: [...this.#snapshot.errors, { line: null, message: "Drone " + message.droneId + ": " + error }],
        };
      }
    }
    this.#cooperativeBudgets.delete(message.droneId);
    this.#publish({});
  }

  #cancelCooperativeDescendants(parentId: number, reason: string): void {
    const children = this.#cooperativeChildrenByParent.get(parentId);
    if (!children) return;
    this.#cooperativeChildrenByParent.delete(parentId);
    for (const childId of children) {
      this.#cooperativeAbortControllers.get(childId)?.abort(reason);
      this.#cooperativeAbortControllers.delete(childId);
      this.#cooperativeBudgets.delete(childId);
      this.#cancelCooperativeDescendants(childId, reason);
      const child = this.core.drones.get(childId);
      if (child?.status === "running") this.core.drones.complete(childId, null, reason);
      const owner = this.#cooperativeParentByChild.get(childId);
      if (owner !== undefined) {
        const siblings = this.#cooperativeChildrenByParent.get(owner);
        siblings?.delete(childId);
        if (siblings?.size === 0) this.#cooperativeChildrenByParent.delete(owner);
      }
      this.#cooperativeParentByChild.delete(childId);
    }
    this.#publish({});
  }

  async #handleCall(active: ActiveRun, message: Extract<PythonWorkerOutbound, { type: "call" }>): Promise<void> {
    const control = message.control;
    if (this.#activeRun !== active || active.stopRequested) {
      signalRpcStopped(control);
      return;
    }

    active.pendingControl = control;
    try {
      let response: GameApiResponse = await this.core.call(message.name, message.args, {
        signal: active.abortController.signal,
        budget: active.budget,
        drone: this.core.drone,
      });
      if (response.ok && message.name === "spawn_drone" && typeof response.value === "number") {
        this.#launchChild(response.value);
      }
      if (response.ok && message.name === "wait_for" && typeof response.value === "number") {
        const result = await this.core.drones.waitFor(response.value);
        response = { ok: true, value: result as ApiValue };
      }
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

  #launchChild(id: number): void {
    const managed = this.core.drones.get(id);
    if (!managed || managed.status !== "running" || this.#children.has(id)) return;
    let worker: Worker;
    try {
      worker = this.#workerFactory();
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause);
      this.core.drones.complete(id, null, error);
      this.#snapshot = { ...this.#snapshot, errors: [...this.#snapshot.errors, { line: null, message: "Drone " + id + ": " + error }] };
      this.#publish({});
      return;
    }
    const child: ChildRuntime = {
      id,
      runId: ++this.#nextRunId,
      worker,
      interrupt: null,
      budget: new RunBudget(),
      abortController: new AbortController(),
      pendingControl: null,
    };
    this.#children.set(id, child);
    worker.addEventListener("message", (event: MessageEvent<PythonWorkerOutbound>) => {
      if (this.#children.get(id) !== child || !isWorkerMessage(event.data)) return;
      const message = event.data;
      if (message.type === "ready") {
        child.interrupt = new Int32Array(message.interruptBuffer);
        worker.postMessage({
          type: "run",
          runId: child.runId,
          droneId: id,
          source: managed.task.source,
          modules: managed.task.modules,
          manifest: this.core.registry.pythonManifest(),
          stepControl: null,
          entryFunction: managed.task.functionName,
          entryCodeJson: managed.task.functionPayload,
          entryArgsJson: JSON.stringify(managed.task.args),
          entryGlobalsJson: JSON.stringify(managed.task.globals),
        } satisfies PythonWorkerInbound);
        return;
      }
      if (message.type === "initialization-error") {
        this.#completeChild(child, null, message.message);
        return;
      }
      if (message.type === "initialization-progress") return;
      if (message.runId === child.runId && (("droneId" in message ? message.droneId : undefined) ?? id) === id) this.#onChildMessage(child, message);
    });
    worker.addEventListener("error", (event: ErrorEvent) => {
      if (this.#children.get(id) !== child) return;
      this.#completeChild(child, null, event.message || "Spawned Drone worker failed.");
    });
    worker.postMessage({ type: "initialize" } satisfies PythonWorkerInbound);
    this.#publish({});
  }

  #onChildMessage(child: ChildRuntime, message: Exclude<PythonWorkerOutbound, { type: "ready" | "initialization-error" | "initialization-progress" }>): void {
    switch (message.type) {
      case "call":
        void this.#handleChildCall(child, message);
        break;
      case "stdout": {
        const output = [...this.#snapshot.output, "[Drone " + child.id + "] " + message.text].slice(-MAX_OUTPUT_LINES);
        this.#publish({ output });
        break;
      }
      case "completed": {
        let result: unknown = null;
        if (message.resultJson !== undefined) {
          try { result = JSON.parse(message.resultJson) as unknown; }
          catch { result = message.resultJson; }
        }
        this.#completeChild(child, result);
        break;
      }
      case "stopped":
        this.#completeChild(child, null, "Program stopped.");
        break;
      case "error":
        this.#completeChild(child, null, message.message);
        break;
      case "step-paused":
        break;
    }
  }

  async #handleChildCall(child: ChildRuntime, message: Extract<PythonWorkerOutbound, { type: "call" }>): Promise<void> {
    const control = message.control;
    const managed = this.core.drones.get(child.id);
    if (this.#children.get(child.id) !== child || !managed || managed.status !== "running") {
      signalRpcStopped(control);
      return;
    }
    child.pendingControl = control;
    try {
      let response: GameApiResponse = await this.core.call(message.name, message.args, {
        signal: child.abortController.signal,
        budget: child.budget,
        drone: managed.controller,
        droneId: child.id,
      });
      if (response.ok && message.name === "spawn_drone" && typeof response.value === "number") {
        this.#launchChild(response.value);
      }
      if (response.ok && message.name === "wait_for" && typeof response.value === "number") {
        const result = await this.core.drones.waitFor(response.value);
        response = { ok: true, value: result as ApiValue };
      }
      const isAction = this.core.registry.get(message.name)?.kind === "action";
      const actionCommitted = response.ok || (!response.ok && response.error.code === "animation_failed");
      if (isAction && actionCommitted) this.#publish({ actionsCompleted: this.#snapshot.actionsCompleted + 1 });
      else this.#publish({});
      if (this.#children.get(child.id) !== child) signalRpcStopped(control);
      else writeRpcResponse(control, response);
    } catch (cause) {
      if (this.#children.get(child.id) === child) {
        writeRpcResponse(control, {
          ok: false,
          error: { code: "internal", message: cause instanceof Error ? cause.message : String(cause) },
        });
      } else {
        signalRpcStopped(control);
      }
    } finally {
      if (child.pendingControl === control) child.pendingControl = null;
    }
  }

  #completeChild(child: ChildRuntime, result: unknown, error: string | null = null): void {
    if (this.#children.get(child.id) !== child) return;
    child.abortController.abort();
    child.worker.terminate();
    this.#children.delete(child.id);
    this.core.drones.complete(child.id, result, error);
    if (error) this.#snapshot = { ...this.#snapshot, errors: [...this.#snapshot.errors, { line: null, message: "Drone " + child.id + ": " + error }] };
    if (this.#children.size === 0 && this.core.drones.activeChildren().length === 0 && this.#activeRun === null && this.#snapshot.state === "running") {
      this.core.drones.pruneFinished();
      this.core.drones.setMaxDrones(MAX_DRONES);
      const failed = this.#snapshot.errors.length > 0;
      this.#publish({
        state: failed ? "error" : "completed",
        message: failed ? "All spawned Drones finished; the main Drone reported an error." : "All Drones finished.",
        currentLine: null,
      });
    } else {
      this.#publish({});
    }
  }

  #stopChildren(): void {
    const active = this.#activeRun;
    if (active?.cooperative) {
      this.#worker?.postMessage({
        type: "cooperative-stop", runId: active.id, reason: "Program stopped.",
      } satisfies PythonWorkerInbound);
      for (const child of this.core.drones.activeChildren()) {
        this.core.drones.complete(child.id, null, "Program stopped.");
      }
      this.#cooperativeBudgets.clear();
      for (const controller of this.#cooperativeAbortControllers.values()) controller.abort("Program stopped.");
      this.#cooperativeAbortControllers.clear();
      this.#cooperativeParentByChild.clear();
      this.#cooperativeChildrenByParent.clear();
    }
    for (const child of [...this.#children.values()]) {
      child.abortController.abort();
      if (child.pendingControl) signalRpcStopped(child.pendingControl);
      if (child.interrupt) {
        Atomics.store(child.interrupt, 0, INTERRUPT_SIGNAL);
        Atomics.notify(child.interrupt, 0);
      }
      child.worker.terminate();
      this.#children.delete(child.id);
      this.core.drones.complete(child.id, null, "Program stopped.");
    }
    if (!active) {
      for (const child of this.core.drones.activeChildren()) {
        this.core.drones.complete(child.id, null, "Program stopped.");
      }
    }
    if (!this.#activeRun && this.#snapshot.state === "running") {
      this.core.drones.pruneFinished();
      this.core.drones.setMaxDrones(MAX_DRONES);
      this.#publish({ state: "stopped", message: "Spawned Drones stopped." });
    } else {
      this.#publish({});
    }
  }

  #interruptRun(active: ActiveRun): void {
    active.abortController.abort();
    if (active.pendingControl) signalRpcStopped(active.pendingControl);
    if (active.stepControl) {
      const gate = new Int32Array(active.stepControl);
      Atomics.store(gate, 0, -1);
      Atomics.notify(gate, 0);
    }
    if (this.#interrupt) {
      Atomics.store(this.#interrupt, 0, INTERRUPT_SIGNAL);
      Atomics.notify(this.#interrupt, 0);
    }
  }

  #scheduleStopRecovery(active: ActiveRun): void {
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
      this.#finish(active, "stopped", "Program stopped. Python runtime was restarted after it did not acknowledge Stop.");

      // Recovery is automatic: restore the interpreter in the background so the next Run
      // can start immediately. Farm/progression state stays in Game Core on the main thread.
      void this.preload().catch(() => undefined);
    }, this.#stopAckTimeoutMs);
  }

  #finish(active: ActiveRun, outcome: Exclude<PythonRunOutcome, "busy">, message: string, line: number | null = null): void {
    if (this.#activeRun !== active) return;
    if (active.stopTimeout !== null) clearTimeout(active.stopTimeout);
    this.#activeRun = null;
    this.core.drones.deactivateRoot();
    const lineMatch = message.match(/line ([0-9]+)/i);
    const errors = outcome === "error"
      ? [...this.#snapshot.errors, { line: line ?? (lineMatch ? Number(lineMatch[1]) : null), message }]
      : this.#snapshot.errors;
    const finalOutcome: Exclude<PythonRunOutcome, "busy"> =
      outcome === "completed" && errors.length > 0 ? "error" : outcome;
    const state = finalOutcome === "completed" ? "completed" : finalOutcome === "stopped" ? "stopped" : "error";
    if (active.cooperative && this.core.drones.activeChildren().length > 0) {
      this.#stopChildren();
    }
    const childrenStillRunning = this.#children.size > 0 || this.core.drones.activeChildren().length > 0;
    if (!childrenStillRunning) {
      this.core.drones.pruneFinished();
      this.core.drones.setMaxDrones(MAX_DRONES);
      this.#cooperativeBudgets.clear();
      for (const controller of this.#cooperativeAbortControllers.values()) controller.abort("Run finished.");
      this.#cooperativeAbortControllers.clear();
      this.#cooperativeParentByChild.clear();
      this.#cooperativeChildrenByParent.clear();
    }
    this.#publish({
      state: childrenStillRunning ? "running" : errors.length > 0 ? "error" : state,
      message: childrenStillRunning
        ? "Main Drone " + outcome + "; spawned Drones are still running."
        : errors.length > 0 && outcome === "completed" ? "Program finished with spawned Drone errors." : message,
      errors,
      currentLine: null,
    });
    active.resolve(finalOutcome);
  }

  #publish(patch: Partial<Omit<PythonExecutionSnapshot, "position" | "drones">> & { position?: Position }): void {
    this.#snapshot = { ...this.#snapshot, ...patch, position: patch.position ?? this.core.drone.position, drones: this.core.drones.snapshots() };
    this.#listeners.forEach(listener => listener());
  }
}
