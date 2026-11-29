import { type Direction, isDirection } from "../game-core/drone/drone-state.ts";
import type { PythonWorkerInbound, PythonWorkerOutbound } from "../game-core/runtime/python-runtime-protocol.ts";

type PyProxyLike = {
  set(name: string, value: unknown): void;
  destroy(): void;
  get(name: string): ((source: string) => void) & { destroy?: () => void };
};

type PyodideLike = {
  runPython(code: string, options?: { globals?: PyProxyLike; locals?: PyProxyLike }): PyProxyLike;
  runPythonAsync(code: string, options?: { globals?: PyProxyLike; locals?: PyProxyLike; filename?: string }): Promise<unknown>;
  setStdout(options: { batched: (text: string) => void }): void;
  setStderr(options: { batched: (text: string) => void }): void;
  setInterruptBuffer(buffer: Int32Array): void;
};

type PyodideModule = { loadPyodide(options: { indexURL: string }): Promise<PyodideLike> };

const PYODIDE_VERSION = "314.0.8";
const PYODIDE_BASE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
const PYODIDE_MODULE_URL = `${PYODIDE_BASE_URL}pyodide.mjs`;
const STOP_MARKER = "__VERDANT_EXECUTION_STOPPED__";

type WorkerScope = {
  postMessage(message: PythonWorkerOutbound): void;
  addEventListener(type: "message", listener: (event: MessageEvent<PythonWorkerInbound>) => void): void;
};
const scope = self as unknown as WorkerScope;
let pyodidePromise: Promise<PyodideLike> | null = null;
let pyodide: PyodideLike | null = null;
let interruptBuffer: SharedArrayBuffer | null = null;
let activeRunId: number | null = null;

function post(message: PythonWorkerOutbound): void {
  scope.postMessage(message);
}

function errorText(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  return String(cause);
}

async function initialize(): Promise<void> {
  if (pyodidePromise) return pyodidePromise.then(() => undefined);

  pyodidePromise = (async () => {
    if (typeof SharedArrayBuffer === "undefined") {
      throw new Error("SharedArrayBuffer is unavailable. Enable cross-origin isolation (COOP/COEP headers) to run Python.");
    }

    const module = await import(/* @vite-ignore */ PYODIDE_MODULE_URL) as PyodideModule;
    const runtime = await module.loadPyodide({ indexURL: PYODIDE_BASE_URL });
    interruptBuffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
    runtime.setInterruptBuffer(new Int32Array(interruptBuffer));
    runtime.setStdout({
      batched: text => {
        if (activeRunId !== null) post({ type: "stdout", runId: activeRunId, text });
      },
    });
    runtime.setStderr({
      batched: text => {
        if (activeRunId !== null) post({ type: "stdout", runId: activeRunId, text });
      },
    });
    runtime.runPython(`
import ast as _ast

def _verdant_validate(source):
    tree = _ast.parse(source, filename="main.py")
    forbidden_calls = {"__import__", "eval", "exec", "compile"}
    for node in _ast.walk(tree):
        if isinstance(node, (_ast.Import, _ast.ImportFrom)):
            raise ImportError("Python imports are disabled in Verdant. Use the unlocked Game API.")
        if isinstance(node, _ast.Call) and isinstance(node.func, _ast.Name) and node.func.id in forbidden_calls:
            raise PermissionError(f"The function '{node.func.id}' is not available in Verdant.")
`);
    pyodide = runtime;
    return runtime;
  })();

  try {
    await pyodidePromise;
    post({ type: "ready", interruptBuffer: interruptBuffer! });
  } catch (cause) {
    pyodidePromise = null;
    post({ type: "initialization-error", message: errorText(cause) });
  }
}

function requestGameAction(direction: Direction): boolean {
  if (activeRunId === null) throw new Error("Game API called outside an active run.");
  if (!isDirection(direction)) throw new TypeError("move() expects North, East, South, or West.");

  const controlBuffer = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT * 2);
  const control = new Int32Array(controlBuffer);
  post({
    type: "action",
    runId: activeRunId,
    action: { type: "move", direction },
    control: controlBuffer,
  });

  const waitResult = Atomics.wait(control, 0, 0, 30_000);
  if (waitResult === "timed-out") throw new Error("A game action timed out while waiting for its animation.");
  const status = Atomics.load(control, 0);
  if (status === -1) throw new Error(STOP_MARKER);
  if (status === -2 && Atomics.load(control, 1) === 1) throw new Error("The program exceeded the limit of 500 game actions per Run.");
  if (status !== 1) throw new Error("The game rejected this action.");
  return Atomics.load(control, 1) === 1;
}

const GAME_API_BOOTSTRAP = `
North = "up"
East = "right"
South = "down"
West = "left"

def move(direction):
    """Move the drone one tile. Returns True when the move is accepted."""
    if direction not in (North, East, South, West):
        raise ValueError("move() expects North, East, South, or West.")
    return bool(__verdant_rpc(direction))
`;

async function executeRun(runId: number, source: string): Promise<void> {
  if (!pyodide) {
    post({ type: "error", runId, message: "Python runtime has not initialized." });
    return;
  }
  if (activeRunId !== null) {
    post({ type: "error", runId, message: "A Python program is already running." });
    return;
  }

  activeRunId = runId;
  if (interruptBuffer) Atomics.store(new Int32Array(interruptBuffer), 0, 0);

  let namespace: PyProxyLike | null = null;
  try {
    const validate = pyodide.runPython("_verdant_validate") as ((source: string) => void) & { destroy?: () => void };
    try {
      validate(source);
    } finally {
      validate.destroy?.();
    }

    namespace = pyodide.runPython(`
_builtin_source = __builtins__
_allowed_builtins = dict(_builtin_source if isinstance(_builtin_source, dict) else vars(_builtin_source))
for _name in ("__import__", "eval", "exec", "compile", "open", "input"):
    _allowed_builtins.pop(_name, None)
{"__builtins__": _allowed_builtins}
`);
    namespace.set("__name__", "__main__");\n    namespace.set("__file__", "main.py");\n    namespace.set("__verdant_rpc", requestGameAction);
    pyodide.runPython(GAME_API_BOOTSTRAP, { globals: namespace, locals: namespace });
    await pyodide.runPythonAsync(source, {
      globals: namespace,
      locals: namespace,
      filename: "main.py",
    });
    post({ type: "completed", runId });
  } catch (cause) {
    const message = errorText(cause);
    if (message.includes(STOP_MARKER) || message.includes("KeyboardInterrupt")) {
      post({ type: "stopped", runId });
    } else {
      post({ type: "error", runId, message });
    }
  } finally {
    namespace?.destroy();
    activeRunId = null;
  }
}

scope.addEventListener("message", (event: MessageEvent<PythonWorkerInbound>) => {
  const message = event.data;
  if (message.type === "initialize") {
    void initialize();
    return;
  }
  if (message.type === "run") {
    void executeRun(message.runId, message.source);
  }
});
