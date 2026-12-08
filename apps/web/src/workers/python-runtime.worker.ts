import type { PythonWorkerInbound, PythonWorkerOutbound } from "../game-core/runtime/python-runtime-protocol.ts";
import { PYTHON_RUNTIME_SOURCE, formatPythonError } from "../game-core/runtime/python-bootstrap.ts";
import { describePyodideLoadFailure, resolvePyodideBaseUrl } from "../game-core/runtime/pyodide-config.ts";
import { createRpcBuffer, waitForRpcResponse } from "../game-core/runtime/rpc-channel.ts";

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

function post(message: PythonWorkerOutbound): void {
  scope.postMessage(message);
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function loadRuntime(): Promise<PyodideLike> {
  if (typeof SharedArrayBuffer === "undefined" || !scope.crossOriginIsolated) {
    throw new Error(
      `The Python worker is not cross-origin isolated (crossOriginIsolated=${scope.crossOriginIsolated}, SharedArrayBuffer=${typeof SharedArrayBuffer !== "undefined" ? "available" : "unavailable"}). ` +
      "The worker script response must also carry Cross-Origin-Embedder-Policy: require-corp; check the headers of the worker file in DevTools → Network.",
    );
  }

  const baseUrl = resolvePyodideBaseUrl(import.meta.env.VITE_PYODIDE_BASE_URL as string | undefined, scope.location.origin);
  let runtime: PyodideLike;
  try {
    const module = await import(/* @vite-ignore */ `${baseUrl}pyodide.mjs`) as PyodideModule;
    runtime = await module.loadPyodide({ indexURL: baseUrl });
  } catch (cause) {
    throw new Error(describePyodideLoadFailure(baseUrl, cause, scope.location.origin));
  }

  interruptBuffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
  runtime.setInterruptBuffer(new Int32Array(interruptBuffer));
  const forward = (text: string) => { if (activeRunId !== null) post({ type: "stdout", runId: activeRunId, droneId: activeDroneId, text }); };
  runtime.setStdout({ batched: forward });
  runtime.setStderr({ batched: forward });
  runtime.runPython(PYTHON_RUNTIME_SOURCE);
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

/** Forwards one Game API call to Game Core and blocks until the matching animation has finished. */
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
  if (message.type === "run") {
    void executeRun(message.runId, message.source, message.modules ?? {}, message.manifest, message.stepControl, message.droneId ?? 0, message.entryFunction, message.entryCodeJson, message.entryArgsJson, message.entryGlobalsJson);
  }
});

