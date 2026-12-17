/**
 * Runs the production Python Worker in-process on the npm build of Pyodide (same version as the CDN one),
 * so tests cover the real compiler, continuation bridge, scheduler, controller and Game Core.
 * Only the Worker transport and the browser-only Pyodide URL loading are replaced.
 */
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PythonRuntimeController } from "../game-core/runtime/python-runtime-controller.ts";
import { DroneController } from "../game-core/drone/drone-controller.ts";
import { FarmState } from "../game-core/farm/farm-state.ts";

registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith("/workers/python-runtime.worker.ts")) return nextLoad(url, context);
    const replace = (text: string, from: string, to: string) => {
      if (!text.includes(from)) throw new Error(`Test harness is out of date: "${from}" not found in the worker.`);
      return text.replace(from, to);
    };
    let source = readFileSync(fileURLToPath(url), "utf8");
    source = replace(source, "import.meta.env.VITE_PYODIDE_BASE_URL as string | undefined", "undefined");
    source = replace(source, 'await import(/* @vite-ignore */ baseUrl + "pyodide.mjs") as PyodideModule', 'await import("pyodide") as unknown as PyodideModule');
    source = replace(source, "loadPyodide({ indexURL: baseUrl })", "loadPyodide({} as { indexURL: string })");
    return { format: "module-typescript", source, shortCircuit: true };
  },
});

type Listener = (event: { data: unknown }) => void;
const toWorker: Listener[] = [];
const toMain: Listener[] = [];
Object.assign(globalThis, {
  self: {
    crossOriginIsolated: true,
    location: { origin: "http://localhost" },
    addEventListener: (_type: string, listener: Listener) => toWorker.push(listener),
    postMessage: (data: unknown) => { setImmediate(() => toMain.forEach(listener => listener({ data }))); },
  },
});
await import("../workers/python-runtime.worker.ts");

const fakeWorker = () => ({
  addEventListener: (type: string, listener: Listener) => { if (type === "message") { toMain.length = 0; toMain.push(listener); } },
  postMessage: (data: unknown) => { setImmediate(() => toWorker.forEach(listener => listener({ data }))); },
  terminate: () => {},
}) as unknown as Worker;

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

export function createGame(options: Readonly<{ size?: number; random?: () => number }> = {}) {
  const bounds = { width: options.size ?? 4, height: options.size ?? 4 };
  const drone = new DroneController(bounds);
  const stock = 100_000;
  const farm = new FarmState(bounds, {
    hay: stock, wood: stock, carrot: stock, pumpkin: stock, cactus: stock, water: stock, fertilizer: stock, "weird-substance": stock,
  }, { random: options.random ?? seededRandom(1) });
  const runtime = new PythonRuntimeController({
    drone, farm, workerFactory: fakeWorker,
    animator: { moveTo: () => Promise.resolve() },
    readEnvironment: () => ({ crossOriginIsolated: true, sharedArrayBuffer: true, mode: "test" }) as never,
  });
  const run = async (source: string, modules?: Record<string, string>) => {
    const outcome = await runtime.run(source, { modules });
    const snapshot = runtime.getSnapshot();
    return { outcome, output: snapshot.output, errors: snapshot.errors.map(error => error.message) };
  };
  return { runtime, farm, drone, run };
}
