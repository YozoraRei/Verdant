import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { describe, it } from "node:test";
import type { EffectAnimator } from "../api/game-animator.ts";
import { DroneController } from "../drone/drone-controller.ts";
import type { Position } from "../drone/drone-state.ts";
import { DEFAULT_FARM_BOUNDS, type FarmBounds } from "../farm/farm-bounds.ts";
import { FarmState } from "../farm/farm-state.ts";
import { ProgressionState } from "../progression/progression-state.ts";
import { PYTHON_RUNTIME_SOURCE } from "./python-bootstrap.ts";
import type { PythonWorkerInbound, PythonWorkerOutbound } from "./python-runtime-protocol.ts";
import { PythonRuntimeController } from "./python-runtime-controller.ts";
import { RPC_PENDING, createRpcBuffer, peekRpcStatus, waitForRpcResponse } from "./rpc-channel.ts";

/**
 * End-to-end tests of the real bootstrap running in real CPython, wired to the real
 * PythonRuntimeController, GameCore and shared-buffer RPC channel. Only two things are stand-ins:
 * the interpreter is CPython (not Pyodide) and the blocking wait is a pipe read (not Atomics.wait).
 * The browser-side Pyodide check lives in apps/web/e2e (needs a browser and network).
 */
const PYTHON_EXECUTABLE = ["python3", "python"].find(command => spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0) ?? null;
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
/** Waits (real time, the interpreter is a subprocess) until `condition` holds. */
async function waitFor(condition: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for condition");
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

const DRIVER = `
import contextlib, json, sys

class Out:
    def __init__(self): self.buffer = ""
    def write(self, text):
        self.buffer += text
        while "\n" in self.buffer:
            line, self.buffer = self.buffer.split("\n", 1)
            emit({"t": "stdout", "text": line})
        return len(text)
    def flush(self): pass

def emit(message):
    sys.__stdout__.write(json.dumps(message) + "\n"); sys.__stdout__.flush()

payload = json.loads(sys.stdin.readline())
g = {"__name__": "pyodide_globals"}
exec(payload["runtime"], g)

def rpc(name, *args):
    emit({"t": "call", "name": name, "args": list(args)})
    return sys.stdin.readline().strip()

try:
    g["_verdant_validate"](payload["source"])
    ns = g["_verdant_new_namespace"]()
    g["_verdant_populate"](ns, json.dumps(payload["manifest"]), rpc)
    with contextlib.redirect_stdout(Out()):
        exec(compile(payload["source"], "main.py", "exec"), ns)
    emit({"t": "done", "error": None})
except BaseException as e:
    emit({"t": "done", "error": type(e).__name__ + ": " + str(e)})
`;

/** A worker whose "Pyodide" is a CPython subprocess. Mirrors the real worker's call/reply semantics. */
class PythonProcessWorker {
  readonly #listeners = new Map<string, Array<(event: never) => void>>();
  readonly controls: SharedArrayBuffer[] = [];
  readonly processes: ChildProcessWithoutNullStreams[] = [];
  terminated = false;

  addEventListener(type: string, listener: (event: never) => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }

  terminate(): void {
    this.terminated = true;
    for (const child of this.processes) child.kill();
  }

  postMessage(message: PythonWorkerInbound): void {
    if (message.type === "initialize") {
      queueMicrotask(() => this.#emit({ type: "ready", interruptBuffer: new SharedArrayBuffer(4) }));
      return;
    }
    void this.#run(message);
  }

  #emit(message: PythonWorkerOutbound): void {
    for (const listener of this.#listeners.get("message") ?? []) listener({ data: message } as never);
  }

  async #run(message: Extract<PythonWorkerInbound, { type: "run" }>): Promise<void> {
    const child = spawn(PYTHON_EXECUTABLE!, ["-u", "-c", DRIVER]);
    this.processes.push(child);
    child.stdin.write(JSON.stringify({ runtime: PYTHON_RUNTIME_SOURCE, manifest: message.manifest, source: message.source }) + "\n");
    for await (const line of createInterface({ input: child.stdout })) {
      const event = JSON.parse(line) as { t: string; name?: string; args?: unknown[]; text?: string; error?: string | null };
      if (event.t === "stdout") this.#emit({ type: "stdout", runId: message.runId, text: event.text! });
      else if (event.t === "call") {
        const control = createRpcBuffer();
        this.controls.push(control);
        this.#emit({ type: "call", runId: message.runId, name: event.name!, args: event.args!, control });
        while (peekRpcStatus(control) === RPC_PENDING) await tick();
        const result = waitForRpcResponse(control, 0);
        const reply = result.kind === "response" ? result.response
          : { ok: false, error: { code: "stopped", message: "Program stopped." } };
        child.stdin.write(JSON.stringify(reply) + "\n");
      } else if (event.t === "done") {
        child.stdin.end();
        const error = event.error;
        if (error === null) this.#emit({ type: "completed", runId: message.runId });
        else if (error?.startsWith("KeyboardInterrupt")) this.#emit({ type: "stopped", runId: message.runId });
        else this.#emit({ type: "error", runId: message.runId, message: error!, line: null });
        return;
      }
    }
  }
}

class RecordingAnimator implements EffectAnimator {
  readonly moves: Position[] = [];
  readonly wraps: boolean[] = [];
  hold = false;
  #release: (() => void) | null = null;
  moveTo(target: Position, _ms: number, signal: AbortSignal, options?: Readonly<{ wrapped?: boolean }>): Promise<void> {
    this.moves.push(target);
    this.wraps.push(options?.wrapped === true);
    if (!this.hold) return new Promise(resolve => setImmediate(resolve));
    return new Promise(resolve => { this.#release = resolve; signal.addEventListener("abort", () => resolve(), { once: true }); });
  }
  playEffect(): Promise<void> { return Promise.resolve(); }
  release(): void { this.#release?.(); this.#release = null; }
}

function setup(bounds: FarmBounds = DEFAULT_FARM_BOUNDS) {
  const drone = new DroneController(bounds);
  const farm = new FarmState(bounds);
  const progression = new ProgressionState();
  const animator = new RecordingAnimator();
  const workers: PythonProcessWorker[] = [];
  const runtime = new PythonRuntimeController({
    drone, farm, progression, animator, isCrossOriginIsolated: () => true,
    workerFactory: () => { const worker = new PythonProcessWorker(); workers.push(worker); return worker as unknown as Worker; },
  });
  return { drone, farm, progression, animator, workers, runtime };
}

describe("Python runtime end to end (CPython-backed)", { skip: PYTHON_EXECUTABLE ? false : "Python (python3 or python) is not installed" }, () => {
  it("for step in range(3): print(step) prints 0, 1, 2", async () => {
    const { runtime } = setup();
    assert.equal(await runtime.run("for step in range(3):\n    print(step)\n"), "completed");
    assert.deepEqual(runtime.getSnapshot().output, ["0", "1", "2"]);
  });

  it("for step in range(3): move(North) calls move exactly three times and ends three tiles up", async () => {
    const { runtime, animator, drone, farm } = setup();
    assert.equal(await runtime.run("for step in range(3):\n    move(North)\n"), "completed");
    assert.deepEqual(animator.moves, [[0, 1], [0, 2], [0, 3]]);
    assert.deepEqual(drone.position, [0, 3]);
    assert.equal(runtime.getSnapshot().actionsCompleted, 3);
    assert.equal(farm.tick, 600, "three 200-tick moves");
  });

  it("nested loops produce all six combinations in order", async () => {
    const { runtime } = setup();
    await runtime.run("for x in range(2):\n    for y in range(3):\n        print(x, y)\n");
    assert.deepEqual(runtime.getSnapshot().output, ["0 0", "0 1", "0 2", "1 0", "1 1", "1 2"]);
  });

  it("two actions per iteration give six strictly ordered actions", async () => {
    const { runtime, animator, workers } = setup();
    assert.equal(await runtime.run("for step in range(3):\n    move(North)\n    move(East)\n"), "completed");
    assert.deepEqual(animator.moves, [[0, 1], [1, 1], [1, 2], [2, 2], [2, 3], [3, 3]]);
    assert.equal(runtime.getSnapshot().actionsCompleted, 6);
    assert.equal(workers[0].controls.length, 6);
  });

  it("does not issue the next action until the current animation has finished", async () => {
    const { runtime, animator, workers } = setup();
    animator.hold = true;
    const run = runtime.run("for step in range(3):\n    move(North)\n");
    await waitFor(() => animator.moves.length === 1);
    await new Promise(resolve => setTimeout(resolve, 100)); // give a buggy runtime time to issue the next action early
    assert.equal(animator.moves.length, 1);
    assert.equal(workers[0].controls.length, 1);
    for (let expected = 2; expected <= 3; expected += 1) {
      animator.release();
      await waitFor(() => animator.moves.length === expected);
      await new Promise(resolve => setTimeout(resolve, 50));
      assert.equal(animator.moves.length, expected);
    }
    animator.release();
    assert.equal(await run, "completed");
    assert.equal(runtime.getSnapshot().actionsCompleted, 3);
  });

  it("marks edge crossings for a visible return flight while preserving toroidal positions", async () => {
    const { runtime, animator } = setup({ width: 2, height: 2 });
    await runtime.run("for step in range(3):\n    move(North)\n");
    assert.deepEqual(animator.moves, [[0, 1], [0, 0], [0, 1]]);
    assert.deepEqual(animator.wraps, [false, true, true], "each boundary crossing must request a wrapped flight");
  });

  it("keeps farm and drone state between Runs but gives each Run a fresh namespace", async () => {
    const { runtime, drone, farm } = setup();
    assert.equal(await runtime.run("leftover = 41\nmove(East)\n"), "completed");
    assert.equal(await runtime.run("print('leftover' in globals())\nmove(East)\n"), "completed");
    assert.deepEqual(runtime.getSnapshot().output, ["False"]);
    assert.deepEqual(drone.position, [2, 0]);
    assert.equal(farm.tick, 400);
  });

  it("Stop while Python waits for an animation ends the Run, stops further actions, and the next Run works", async () => {
    const { runtime, animator, drone } = setup();
    animator.hold = true;
    const run = runtime.run("for step in range(3):\n    move(North)\n");
    await waitFor(() => animator.moves.length === 1);
    runtime.stop();
    assert.equal(await run, "stopped");
    assert.equal(animator.moves.length, 1, "no action is issued after Stop");
    assert.deepEqual(drone.position, [0, 1]);

    animator.hold = false;
    assert.equal(await runtime.run("move(East)"), "completed");
    assert.deepEqual(drone.position, [1, 1]);
  });

  it("a locked Game API fails with APILockedError and an unlocked one in the same program is untouched", async () => {
    const { runtime, drone } = setup();
    assert.equal(await runtime.run("move(North)\nharvest()\nmove(North)\n"), "error");
    assert.match(runtime.getSnapshot().message ?? "", /APILockedError: harvest\(\) is locked/);
    assert.deepEqual(drone.position, [0, 1]);
    assert.equal(runtime.getSnapshot().actionsCompleted, 1);
  });

  it("imports are rejected before anything runs", async () => {
    const { runtime, drone } = setup();
    assert.equal(await runtime.run("move(North)\nimport os\n"), "error");
    assert.deepEqual(drone.position, [0, 0]);
  });
});
