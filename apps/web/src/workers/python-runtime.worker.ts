import type { PythonWorkerInbound, PythonWorkerOutbound } from "../game-core/runtime/python-runtime-protocol.ts";
import { PYTHON_RUNTIME_SOURCE, formatPythonError } from "../game-core/runtime/python-bootstrap.ts";
import { PYTHON_CONTINUATION_TRANSFORM_SOURCE } from "../game-core/runtime/python-continuation-transform.ts";
import {
  PYTHON_CONTINUATION_BRIDGE_SOURCE,
  createPythonContinuationBridge,
  PythonContinuationProgram,
  type PythonContinuationBridgeFunctions,
} from "../game-core/runtime/python-continuation-bridge.ts";
import { CooperativeDroneScheduler } from "../game-core/runtime/cooperative-scheduler.ts";
import { MAX_DRONES } from "../game-core/drone/drone-manager.ts";
import { describePyodideLoadFailure, resolvePyodideBaseUrl } from "../game-core/runtime/pyodide-config.ts";
import { createRpcBuffer, waitForRpcResponse } from "../game-core/runtime/rpc-channel.ts";
import type { GameApiResponse } from "../game-core/api/api-types.ts";
import { lockdownScope } from "./lockdown.ts";
import { createOutputLimiter } from "./output-limit.ts";

type PyCallable = ((...args: unknown[]) => unknown) & { destroy?: () => void };
type PyProxyLike = { destroy(): void };

type PyodideLike = {
  globals: { get(name: string): PyCallable };
  runPython(code: string, options?: { globals: PyProxyLike; locals: PyProxyLike }): unknown;
  runPythonAsync(code: string, options: { globals: PyProxyLike; locals: PyProxyLike; filename: string }): Promise<unknown>;
  setStdout(options: { batched: (text: string) => void }): void;
  setStderr(options: { batched: (text: string) => void }): void;
  setInterruptBuffer(buffer: Int32Array): void;
};

type PyodideModule = { loadPyodide(options: { indexURL: string }): Promise<PyodideLike> };

const CALL_TIMEOUT_MS = 30_000;

type WorkerScope = {
  postMessage(message: PythonWorkerOutbound): void;
  addEventListener(type: "message", listener: (event: MessageEvent<PythonWorkerInbound>) => void): void;
  crossOriginIsolated: boolean;
  location: { origin: string };
};
const scope = self as unknown as WorkerScope;

let pyodidePromise: Promise<PyodideLike> | null = null;
let pyodide: PyodideLike | null = null;
let interruptBuffer: SharedArrayBuffer | null = null;
let activeRunId: number | null = null;
let activeDroneId = 0;
let activeStepControl: Int32Array | null = null;
let cooperativeScheduler: CooperativeDroneScheduler | null = null;
let cooperativeStopped = false;
let nextCooperativeRequestId = 1;

type PendingCooperativeRequest = {
  runId: number;
  resolve: (response: GameApiResponse) => void;
  reject: (cause: unknown) => void;
  signal: AbortSignal;
  abort: () => void;
};
const pendingCooperativeRequests = new Map<number, PendingCooperativeRequest>();

// Captured before the global is locked down, so Python cannot reach the channel to the main thread.
const send = scope.postMessage.bind(scope);
const limitOutput = createOutputLimiter();

function post(message: PythonWorkerOutbound): void {
  send(message);
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function loadRuntime(): Promise<PyodideLike> {
  post({ type: "initialization-progress", progress: 5, stage: "Checking browser isolation" });
  if (typeof SharedArrayBuffer === "undefined" || !scope.crossOriginIsolated) {
    throw new Error(
      "The Python worker is not cross-origin isolated (crossOriginIsolated=" + scope.crossOriginIsolated +
      ", SharedArrayBuffer=" + (typeof SharedArrayBuffer !== "undefined" ? "available" : "unavailable") + "). " +
      "The worker script response must also carry Cross-Origin-Embedder-Policy: require-corp; check the headers of the worker file in DevTools → Network.",
    );
  }

  const baseUrl = resolvePyodideBaseUrl(import.meta.env.VITE_PYODIDE_BASE_URL as string | undefined, scope.location.origin);
  let runtime: PyodideLike;
  try {
    post({ type: "initialization-progress", progress: 20, stage: "Loading Pyodide module" });
    const module = await import(/* @vite-ignore */ baseUrl + "pyodide.mjs") as PyodideModule;
    post({ type: "initialization-progress", progress: 35, stage: "Downloading Python runtime files" });
    runtime = await module.loadPyodide({ indexURL: baseUrl });
    post({ type: "initialization-progress", progress: 75, stage: "Configuring Python runtime" });
  } catch (cause) {
    throw new Error(describePyodideLoadFailure(baseUrl, cause, scope.location.origin));
  }

  interruptBuffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
  runtime.setInterruptBuffer(new Int32Array(interruptBuffer));
  const forward = (text: string) => {
    if (activeRunId === null) return;
    const line = limitOutput(text);
    if (line !== null) post({ type: "stdout", runId: activeRunId, droneId: activeDroneId, text: line });
  };
  runtime.setStdout({ batched: forward });
  runtime.setStderr({ batched: forward });
  post({ type: "initialization-progress", progress: 90, stage: "Preparing Verdant Python APIs" });
  runtime.runPython(PYTHON_RUNTIME_SOURCE);
  lockdownScope(self);
  return runtime;
}

async function initialize(): Promise<void> {
  if (!pyodidePromise) {
    pyodidePromise = loadRuntime();
    pyodidePromise.then(runtime => { pyodide = runtime; }, () => { pyodidePromise = null; });
  }
  try {
    await pyodidePromise;
    post({ type: "ready", interruptBuffer: interruptBuffer!, workerCrossOriginIsolated: scope.crossOriginIsolated });
  } catch (cause) {
    post({ type: "initialization-error", message: errorText(cause) });
  }
}

/** Legacy blocking RPC, retained for Step mode during the migration. */
function callGameApi(name: string, ...args: unknown[]): string {
  const fail = (code: string, message: string) => JSON.stringify({ ok: false, error: { code, message } });
  if (activeRunId === null) return fail("internal", "Game API called outside an active run.");

  const control = createRpcBuffer();
  post({ type: "call", runId: activeRunId, droneId: activeDroneId, name, args, control });
  const result = waitForRpcResponse(control, name === "wait_for" ? Number.POSITIVE_INFINITY : CALL_TIMEOUT_MS);
  if (result.kind === "stopped") return fail("stopped", "Program stopped.");
  if (result.kind === "timeout") return fail("timeout", "A game action timed out while waiting for its animation.");
  if (activeStepControl) {
    post({ type: "step-paused", runId: activeRunId, droneId: activeDroneId });
    const gate = activeStepControl;
    let command = Atomics.load(gate, 0);
    while (command === 0) {
      Atomics.wait(gate, 0, 0);
      command = Atomics.load(gate, 0);
    }
    Atomics.store(gate, 0, 0);
    if (command < 0) return fail("stopped", "Program stopped.");
  }
  return JSON.stringify(result.response);
}

function pythonLiteral(value: unknown): string {
  if (value === null) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(pythonLiteral).join(", ") + "]";
  if (typeof value === "object") return "{" + Object.entries(value as Record<string, unknown>).map(([key, item]) => pythonLiteral(key) + ": " + pythonLiteral(item)).join(", ") + "}";
  throw new TypeError("Drone arguments must contain only JSON-compatible values.");
}

function cooperativeRequest(
  kind: "call" | "spawn",
  runId: number,
  droneId: number,
  payload: Readonly<{ name?: string; args?: readonly unknown[] }>,
  signal: AbortSignal,
): Promise<GameApiResponse> {
  const requestId = nextCooperativeRequestId++;
  return new Promise((resolve, reject) => {
    const abort = () => {
      pendingCooperativeRequests.delete(requestId);
      reject(new Error("Drone task was cancelled."));
    };
    if (signal.aborted) {
      abort();
      return;
    }
    const pending: PendingCooperativeRequest = { runId, resolve, reject, signal, abort };
    pendingCooperativeRequests.set(requestId, pending);
    signal.addEventListener("abort", abort, { once: true });
    if (kind === "call") {
      post({
        type: "cooperative-call", runId, requestId, droneId,
        name: payload.name ?? "", args: payload.args ?? [],
      });
    } else {
      post({ type: "cooperative-spawn", runId, requestId, parentDroneId: droneId });
    }
  });
}

function receiveCooperativeResponse(message: Extract<PythonWorkerInbound, { type: "cooperative-response" }>): void {
  const pending = pendingCooperativeRequests.get(message.requestId);
  if (!pending || pending.runId !== message.runId) return;
  pendingCooperativeRequests.delete(message.requestId);
  pending.signal.removeEventListener("abort", pending.abort);
  pending.resolve(message.response);
}

function rejectPendingCooperativeRequests(reason: string): void {
  for (const [id, pending] of pendingCooperativeRequests) {
    pending.signal.removeEventListener("abort", pending.abort);
    pendingCooperativeRequests.delete(id);
    pending.reject(new Error(reason));
  }
}

function stopCooperativeRun(runId: number, reason: string): void {
  if (activeRunId !== runId) return;
  cooperativeStopped = true;
  cooperativeScheduler?.cancel(reason);
  rejectPendingCooperativeRequests(reason);
}

async function executeCooperativeRun(
  runId: number,
  source: string,
  modules: Readonly<Record<string, string>>,
  manifest: Extract<PythonWorkerInbound, { type: "run" }>[ "manifest" ],
): Promise<void> {
  if (!pyodide) {
    post({ type: "error", runId, droneId: 0, message: "Python runtime has not initialized.", line: null });
    return;
  }
  if (activeRunId !== null) {
    post({ type: "error", runId, droneId: 0, message: "A Python program is already running.", line: null });
    return;
  }

  activeRunId = runId;
  activeDroneId = 0;
  activeStepControl = null;
  cooperativeStopped = false;
  nextCooperativeRequestId = 1;
  if (interruptBuffer) Atomics.store(new Int32Array(interruptBuffer), 0, 0);

  const validate = pyodide.globals.get("_verdant_validate");
  const newNamespace = pyodide.globals.get("_verdant_new_namespace");
  const populate = pyodide.globals.get("_verdant_populate");
  let namespace: PyProxyLike | null = null;
  let bridge: PythonContinuationBridgeFunctions | null = null;
  let rootError: string | null = null;

  try {
    validate(source, JSON.stringify(modules));
    namespace = newNamespace() as PyProxyLike;

    const namespaceOptions = { globals: namespace, locals: namespace };
    pyodide.runPython(
      PYTHON_CONTINUATION_TRANSFORM_SOURCE + "\n" + PYTHON_CONTINUATION_BRIDGE_SOURCE,
      namespaceOptions,
    );
    const compileExpression = "_verdant_compile_workspace("
      + pythonLiteral(source) + ", "
      + pythonLiteral(JSON.stringify(modules)) + ", "
      + pythonLiteral(JSON.stringify(manifest.apis.map(api => api.name))) + ")";
    const compiledText = pyodide.runPython(compileExpression, namespaceOptions);
    if (typeof compiledText !== "string") throw new TypeError("Python continuation compiler returned an invalid result.");
    const compiled = JSON.parse(compiledText) as { main: string; modules: Record<string, string> };

    populate(
      namespace,
      JSON.stringify(manifest),
      callGameApi,
      JSON.stringify(modules),
      source,
      JSON.stringify(compiled.modules),
    );
    pyodide.runPython("_verdant_install_api_guards(_verdant_api_names)", namespaceOptions);
    await pyodide.runPythonAsync(compiled.main, {
      globals: namespace, locals: namespace, filename: "main",
    });
    if (cooperativeStopped) {
      post({ type: "stopped", runId, droneId: 0 });
      return;
    }

    const getNamespaceCallable = (name: string) =>
      pyodide!.runPython(name, namespaceOptions) as PyCallable;
    bridge = createPythonContinuationBridge(getNamespaceCallable);
    const rootToken = String(pyodide.runPython(
      "_verdant_bridge_start(_verdant_main, " + pythonLiteral("[]") + ")",
      namespaceOptions,
    ));
    if (cooperativeStopped) {
      post({ type: "stopped", runId, droneId: 0 });
      return;
    }

    const executeApi = async (
      droneId: number,
      name: string,
      args: readonly unknown[],
      signal: AbortSignal,
    ): Promise<unknown> => {
      const response = await cooperativeRequest("call", runId, droneId, { name, args }, signal);
      if (!response.ok) {
        const failure = new Error(response.error.message) as Error & { code: string };
        failure.code = response.error.code;
        throw failure;
      }
      cooperativeScheduler?.charge(droneId, response.ticks ?? 0);
      return response.value;
    };

    const executeSpawn = async (parentDroneId: number, signal: AbortSignal): Promise<number | null> => {
      const response = await cooperativeRequest("spawn", runId, parentDroneId, {}, signal);
      if (!response.ok) {
        const failure = new Error(response.error.message) as Error & { code: string };
        failure.code = response.error.code;
        throw failure;
      }
      return typeof response.value === "number" ? response.value : null;
    };

    cooperativeScheduler = new CooperativeDroneScheduler(
      executeApi,
      MAX_DRONES,
      executeSpawn,
      droneId => { activeDroneId = droneId; },
      (droneId, state, _result, error) => {
        post({ type: "cooperative-task-finished", runId, droneId, state: state as "completed" | "cancelled" | "failed", error });
        if (droneId === 0 && state === "failed") rootError = error ?? "Main Drone failed.";
      },
    );
    cooperativeScheduler.spawnRoot(new PythonContinuationProgram(rootToken, bridge));
    await cooperativeScheduler.run();

    if (cooperativeStopped) {
      post({ type: "stopped", runId, droneId: 0 });
    } else if (rootError) {
      post({ type: "error", runId, droneId: 0, message: rootError, line: null });
    } else {
      post({ type: "completed", runId, droneId: 0 });
    }
  } catch (cause) {
    const raw = errorText(cause);
    if (cooperativeStopped || raw.includes("KeyboardInterrupt")) {
      post({ type: "stopped", runId, droneId: 0 });
    } else {
      const { message, line } = formatPythonError(raw);
      post({ type: "error", runId, droneId: 0, message, line });
    }
  } finally {
    cooperativeScheduler = null;
    rejectPendingCooperativeRequests("Cooperative Python run finished.");
    try { bridge?.clear(); } catch { /* Interpreter cleanup continues. */ }
    bridge?.step.destroy?.();
    bridge?.close.destroy?.();
    bridge?.clear.destroy?.();
    namespace?.destroy();
    validate.destroy?.();
    newNamespace.destroy?.();
    populate.destroy?.();
    activeRunId = null;
    activeDroneId = 0;
    activeStepControl = null;
  }
}

async function executeRun(
  runId: number, source: string, modules: Readonly<Record<string, string>>,
  manifest: Extract<PythonWorkerInbound, { type: "run" }>["manifest"], stepControl: SharedArrayBuffer | null,
  droneId = 0, entryFunction?: string, entryCodeJson = "{}", entryArgsJson = "[]", entryGlobalsJson = "{}",
): Promise<void> {
  if (!pyodide) {
    post({ type: "error", runId, droneId, message: "Python runtime has not initialized.", line: null });
    return;
  }
  if (activeRunId !== null) {
    post({ type: "error", runId, droneId, message: "A Python program is already running.", line: null });
    return;
  }

  activeRunId = runId;
  activeDroneId = droneId;
  activeStepControl = stepControl ? new Int32Array(stepControl) : null;
  if (interruptBuffer) Atomics.store(new Int32Array(interruptBuffer), 0, 0);

  const validate = pyodide.globals.get("_verdant_validate");
  const newNamespace = pyodide.globals.get("_verdant_new_namespace");
  const populate = pyodide.globals.get("_verdant_populate");
  let namespace: PyProxyLike | null = null;
  try {
    validate(source, JSON.stringify(modules));
    namespace = newNamespace() as PyProxyLike;
    populate(namespace, JSON.stringify(manifest), callGameApi, JSON.stringify(modules), source);
    if (entryFunction) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(entryFunction)) throw new Error("Invalid spawned Drone function name.");
      const args = JSON.parse(entryArgsJson) as unknown[];
      const globals = JSON.parse(entryGlobalsJson) as Record<string, unknown>;
      const globalSetup = Object.entries(globals).map(([key, value]) => {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error("Invalid copied global name.");
        return key + " = _verdant_decode(" + pythonLiteral(value) + ")";
      }).join("\n");
      const invocation = "\n__verdant_entry = _verdant_make_function(" + pythonLiteral(entryCodeJson) + ")\n__verdant_args = _verdant_decode(" + pythonLiteral(args) + ")\n__verdant_result_json = _verdant_encode(__verdant_entry(*__verdant_args))\n";
      await pyodide.runPythonAsync(source + "\n" + globalSetup + invocation, { globals: namespace, locals: namespace, filename: "main" });
      const resultJson = pyodide.runPython("__verdant_result_json", { globals: namespace, locals: namespace }) as string;
      post({ type: "completed", runId, droneId, resultJson });
    } else {
      await pyodide.runPythonAsync(source, { globals: namespace, locals: namespace, filename: "main" });
      post({ type: "completed", runId, droneId });
    }
  } catch (cause) {
    const raw = errorText(cause);
    if (raw.includes("KeyboardInterrupt")) {
      post({ type: "stopped", runId, droneId });
    } else {
      const { message, line } = formatPythonError(raw);
      post({ type: "error", runId, droneId, message, line });
    }
  } finally {
    namespace?.destroy();
    validate.destroy?.();
    newNamespace.destroy?.();
    populate.destroy?.();
    activeRunId = null;
    activeDroneId = 0;
    activeStepControl = null;
  }
}

scope.addEventListener("message", (event: MessageEvent<PythonWorkerInbound>) => {
  const message = event.data;
  if (message.type === "initialize") {
    void initialize();
    return;
  }
  if (message.type === "cooperative-response") {
    receiveCooperativeResponse(message);
    return;
  }
  if (message.type === "cooperative-stop") {
    stopCooperativeRun(message.runId, message.reason ?? "Program stopped.");
    return;
  }
  if (message.type === "run") {
    if (message.cooperative) {
      void executeCooperativeRun(message.runId, message.source, message.modules ?? {}, message.manifest);
    } else {
      void executeRun(
        message.runId, message.source, message.modules ?? {}, message.manifest, message.stepControl,
        message.droneId ?? 0, message.entryFunction, message.entryCodeJson, message.entryArgsJson, message.entryGlobalsJson,
      );
    }
  }
});
