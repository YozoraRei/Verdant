import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { GameApiResponse } from "../api/api-types.ts";
import type { EffectAnimator } from "../api/game-animator.ts";
import { DroneController } from "../drone/drone-controller.ts";
import type { Position } from "../drone/drone-state.ts";
import { FarmState } from "../farm/farm-state.ts";
import { ProgressionState } from "../progression/progression-state.ts";
import type { PythonWorkerInbound, PythonWorkerOutbound } from "./python-runtime-protocol.ts";
import { PythonRuntimeController, type PythonRuntimeStatus } from "./python-runtime-controller.ts";
import { createRuntimeLifecycle } from "./runtime-lifecycle.ts";
import { RPC_PENDING, RPC_STOPPED, createRpcBuffer, peekRpcStatus, waitForRpcResponse } from "./rpc-channel.ts";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

type Call = Readonly<[name: string, ...args: unknown[]]>;

/**
 * Stands in for the Pyodide worker. `script` plays the role of the player's Python program: it
 * issues Game API calls one at a time and, like the real worker, does not continue until the
 * previous call has been answered.
 */
class ScriptedWorker {
  readonly #listeners = new Map<string, Array<(event: never) => void>>();
  readonly runs: Array<Extract<PythonWorkerInbound, { type: "run" }>> = [];
  readonly responses: Array<GameApiResponse | "stopped"> = [];
  readonly controls: SharedArrayBuffer[] = [];
  terminated = false;
  initializeBehavior: "ready" | "error" | "never" = "ready";
  hangRuns = false;
  /** Manually completes a worker created with initializeBehavior "never". */
  becomeReady(): void { this.emit({ type: "ready", interruptBuffer: new SharedArrayBuffer(4) }); }

  readonly script: readonly Call[];
  constructor(script: readonly Call[] = []) { this.script = script; }

  addEventListener(type: string, listener: (event: never) => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }

  postMessage(message: PythonWorkerInbound): void {
    if (message.type === "initialize") {
      if (this.initializeBehavior === "ready") queueMicrotask(() => this.emit({ type: "ready", interruptBuffer: new SharedArrayBuffer(4) }));
      if (this.initializeBehavior === "error") queueMicrotask(() => this.emit({ type: "initialization-error", message: "Could not load Pyodide 314.0.8: Failed to fetch" }));
      return;
    }
    this.runs.push(message);
    if (!this.hangRuns) void this.#play(message.runId);
  }

  async #play(message: Extract<PythonWorkerInbound, { type: "run" }>): Promise<void> {
    const { runId } = message;
    for (const [name, ...args] of this.script) {
      const control = createRpcBuffer();
      this.controls.push(control);
      this.emit({ type: "call", runId, name, args, control });
      while (peekRpcStatus(control) === RPC_PENDING) await tick();
      const result = waitForRpcResponse(control, 0);
      if (result.kind === "stopped") {
        this.responses.push("stopped");
        this.emit({ type: "stopped", runId });
        return;
      }
      if (result.kind !== "response") return;
      this.responses.push(result.response);
      if (!result.response.ok) {
        this.emit({ type: "error", runId, message: `GameAPIError: ${result.response.error.message}`, line: 1 });
        return;
      }
      if (message.stepControl) {
        this.emit({ type: "step-paused", runId });
        const gate = new Int32Array(message.stepControl);
        while (Atomics.load(gate, 0) === 0) await tick();
        const command = Atomics.load(gate, 0);
        Atomics.store(gate, 0, 0);
        if (command < 0) { this.emit({ type: "stopped", runId }); return; }
      }
    }
    this.emit({ type: "completed", runId });
  }

  emit(message: PythonWorkerOutbound): void {
    for (const listener of this.#listeners.get("message") ?? []) listener({ data: message } as never);
  }

  crash(message: string): void {
    for (const listener of this.#listeners.get("error") ?? []) listener({ message } as never);
  }

  terminate(): void { this.terminated = true; }
}

class ManualAnimator implements EffectAnimator {
  readonly moves: Position[] = [];
  readonly effects: string[] = [];
  #resolve: (() => void) | null = null;
  autoFinish = false;
  failNext = false;

  moveTo(target: Position, _durationMs: number, signal: AbortSignal): Promise<void> {
    this.moves.push(target);
    return this.#hold(signal);
  }
  playEffect(effect: { kind: string }, signal: AbortSignal): Promise<void> {
    this.effects.push(effect.kind);
    return this.#hold(signal);
  }
  #hold(signal: AbortSignal): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new Error("renderer failure"));
    }
    if (this.autoFinish) return Promise.resolve();
    return new Promise(resolve => {
      this.#resolve = resolve;
      signal.addEventListener("abort", () => resolve(), { once: true });
    });
  }
  finish(): void { this.#resolve?.(); this.#resolve = null; }
}

function setup(script: readonly Call[], options: { unlock?: readonly string[]; autoFinish?: boolean; inventory?: Record<string, number> } = {}) {
  const drone = new DroneController({ width: 5, height: 5 });
  const farm = new FarmState(drone.bounds, options.inventory);
  const progression = new ProgressionState();
  for (const node of options.unlock ?? []) progression.unlock(node);
  const animator = new ManualAnimator();
  animator.autoFinish = options.autoFinish ?? false;
  const workers: ScriptedWorker[] = [];
  const runtime = new PythonRuntimeController({
    drone, farm, progression, animator,
    workerFactory: () => { const worker = new ScriptedWorker(script); workers.push(worker); return worker as unknown as Worker; },
    isCrossOriginIsolated: () => true,
  });
  return { drone, farm, progression, animator, runtime, workers };
}

describe("PythonRuntimeController: execution", () => {
  it("counts a committed action even when its animation fails", async () => {
    const { runtime, drone, animator } = setup([["move", "up"]], { autoFinish: true });
    animator.failNext = true;
    assert.equal(await runtime.run("move(North)"), "error");
    assert.deepEqual(drone.position, [0, 1], "the action committed before the renderer failed");
    assert.equal(runtime.getSnapshot().actionsCompleted, 1);
    assert.match(runtime.getSnapshot().message ?? "", /animation failed/);
  });

  it("waits for the movement animation before replying to the Python Game API", async () => {
    const { runtime, drone, animator, workers } = setup([["move", "up"]]);
    const run = runtime.run("move(North)");
    await tick(); await tick();

    assert.deepEqual(drone.position, [0, 1]);
    assert.deepEqual(animator.moves, [[0, 1]]);
    assert.equal(peekRpcStatus(workers[0].controls[0]), RPC_PENDING, "the worker must remain blocked while animation is pending");

    animator.finish();
    assert.equal(await run, "completed");
    assert.deepEqual(workers[0].responses, [{ ok: true, value: true }]);
    assert.deepEqual(runtime.getSnapshot().position, [0, 1]);
  });

  it("runs two actions strictly one after the other", async () => {
    const { runtime, animator, workers } = setup([["move", "up"], ["move", "right"]]);
    const run = runtime.run("...");
    await tick(); await tick();
    assert.equal(workers[0].controls.length, 1, "the second action is not issued while the first animates");
    assert.deepEqual(animator.moves, [[0, 1]]);
    animator.finish();
    await tick(); await tick();
    assert.equal(workers[0].controls.length, 2);
    assert.deepEqual(animator.moves, [[0, 1], [1, 1]]);
    animator.finish();
    assert.equal(await run, "completed");
  });

  it("sequences queries and farming actions in program order", async () => {
    const { runtime, farm, workers } = setup(
      [["move", "up"], ["can_harvest"], ["harvest"], ["move", "right"], ["get_entity_type"]],
      { unlock: ["Grass", "Plant", "Operators", "Senses"], autoFinish: true },
    );
    assert.equal(await runtime.run("..."), "completed");
    assert.deepEqual(workers[0].responses, [
      { ok: true, value: true }, { ok: true, value: true }, { ok: true, value: true }, { ok: true, value: true },
      { ok: true, value: "grass" },
    ]);
    assert.equal(farm.itemCount("hay"), 1);
    assert.equal(farm.tick, 602, "three 200-tick actions and two 1-tick queries");
  });

  it("Stop during an animation wakes the worker immediately and leaves a consistent state", async () => {
    const { runtime, drone, farm, workers } = setup([["move", "up"], ["move", "up"]]);
    const run = runtime.run("...");
    await tick(); await tick();
    assert.equal(peekRpcStatus(workers[0].controls[0]), RPC_PENDING);

    runtime.stop();
    assert.equal(peekRpcStatus(workers[0].controls[0]), RPC_STOPPED, "the blocked worker is released without waiting for the animation");
    assert.equal(await run, "stopped");
    assert.equal(workers[0].controls.length, 1, "no further action is issued after Stop");
    assert.deepEqual(drone.position, [0, 1], "the committed move stays committed");
    assert.equal(farm.tick, 200);
    assert.equal(runtime.getSnapshot().state, "stopped");
  });

  it("refuses a second Run while one is active, then accepts one after it ends", async () => {
    const { runtime, animator } = setup([["move", "up"]]);
    const first = runtime.run("...");
    assert.equal(await runtime.run("..."), "busy");
    await tick(); await tick();
    animator.finish();
    assert.equal(await first, "completed");
    animator.autoFinish = true;
    assert.equal(await runtime.run("..."), "completed");
  });

  it("times out a Run after 30 seconds without leaving the runtime stuck", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const { runtime, workers } = setup([["move", "up"]]);
      const run = runtime.run("...");
      await tick(); await tick();
      mock.timers.tick(30_000);
      assert.equal(await run, "error");
      assert.match(runtime.getSnapshot().message ?? "", /Execution time limit exceeded \(30 seconds\)/);
      assert.equal(peekRpcStatus(workers[0].controls[0]), RPC_STOPPED);
      assert.equal(runtime.isBusy, false);
    } finally {
      mock.timers.reset();
    }
  });

  it("enforces the per-Run action limit through Game Core", async () => {
    const script: Call[] = Array.from({ length: 501 }, () => ["move", "up"]);
    const { runtime, workers } = setup(script, { autoFinish: true });
    assert.equal(await runtime.run("..."), "error");
    assert.match(runtime.getSnapshot().message ?? "", /500 game actions per Run/);
    assert.equal(workers[0].responses.length, 501);
    assert.equal(workers[0].responses.filter(response => response !== "stopped" && response.ok).length, 500);
  });
});

describe("PythonRuntimeController: Game API errors and state", () => {
  it("reports a locked API as an error and does not touch the farm", async () => {
    const { runtime, farm } = setup([["harvest"]], { autoFinish: true });
    assert.equal(await runtime.run("harvest()"), "error");
    assert.match(runtime.getSnapshot().message ?? "", /harvest\(\) is locked\. Research "Grass"/);
    assert.deepEqual(runtime.getSnapshot().errors, [{ line: 1, message: runtime.getSnapshot().message }]);
    assert.equal(farm.tick, 0);
    assert.equal(farm.itemCount("hay"), 0);
  });

  it("keeps farm and drone state across Runs, and uses unlocks granted between Runs", async () => {
    const { runtime, farm, progression, drone } = setup([["move", "right"]], { autoFinish: true });
    assert.equal(await runtime.run("..."), "completed");
    assert.equal(await runtime.run("..."), "completed");
    assert.deepEqual(drone.position, [2, 0]);
    assert.equal(farm.tick, 400);

    const lockedFirst = setup([["harvest"]], { autoFinish: true });
    assert.equal(await lockedFirst.runtime.run("..."), "error");
    lockedFirst.progression.unlock("Grass");
    assert.equal(await lockedFirst.runtime.run("..."), "completed");
    assert.equal(lockedFirst.farm.itemCount("hay"), 1);
    void progression;
  });

  it("sends the registry's Python manifest with every Run", async () => {
    const { runtime, workers } = setup([], { autoFinish: true });
    await runtime.run("pass");
    const names = workers[0].runs[0].manifest.apis.map(api => api.name);
    assert.ok(names.includes("move") && names.includes("plant") && names.includes("harvest"));
    assert.equal(workers[0].runs[0].source, "pass");
  });
});

describe("PythonRuntimeController: startup failures", () => {
  it("reports a worker initialization failure and retries with a fresh worker on the next Run", async () => {
    const drone = new DroneController({ width: 5, height: 5 });
    const workers: ScriptedWorker[] = [];
    const runtime = new PythonRuntimeController({
      drone, animator: new ManualAnimator(),
      workerFactory: () => {
        const worker = new ScriptedWorker([]);
        worker.initializeBehavior = workers.length === 0 ? "error" : "ready";
        workers.push(worker);
        return worker as unknown as Worker;
      },
      isCrossOriginIsolated: () => true,
    });
    assert.equal(await runtime.run("pass"), "error");
    assert.match(runtime.getSnapshot().message ?? "", /Could not load Pyodide 314\.0\.8/);
    assert.equal(workers[0].terminated, true);
    assert.equal(await runtime.run("pass"), "completed");
    assert.equal(workers.length, 2);
  });

  it("explains missing COOP/COEP precisely and never starts a worker", async () => {
    let created = 0;
    const runtime = new PythonRuntimeController({
      drone: new DroneController({ width: 5, height: 5 }), animator: new ManualAnimator(),
      workerFactory: () => { created += 1; return new ScriptedWorker() as unknown as Worker; },
      readEnvironment: () => ({ crossOriginIsolated: false, sharedArrayBuffer: false, secureContext: true, protocol: "http:", hostname: "127.0.0.1", topLevel: true, mode: "development" }),
      probeHeaders: async () => ({ coop: null, coep: null }),
    });
    assert.equal(await runtime.run("move(North)"), "error");
    const message = runtime.getSnapshot().message ?? "";
    assert.match(message, /Cross-Origin-Opener-Policy.*missing/);
    assert.match(message, /Cross-Origin-Embedder-Policy.*missing/);
    assert.match(message, /Vite dev server/);
    assert.match(message, /docs\/PYTHON_RUNTIME\.md/);
    assert.equal(created, 0);
  });

  it("a crashing worker ends the Run with an error and the next Run starts a new worker", async () => {
    const { runtime, workers, drone, animator } = setup([["move", "up"]]);
    const run = runtime.run("...");
    await tick(); await tick();
    workers[0].crash("Out of memory");
    assert.equal(await run, "error");
    assert.match(runtime.getSnapshot().message ?? "", /Python worker failed: Out of memory/);
    assert.equal(workers[0].terminated, true);
    assert.deepEqual(drone.position, [0, 1], "the action that completed its commit is not rolled back or duplicated");
    animator.autoFinish = true;
    assert.equal(await runtime.run("..."), "completed");
    assert.equal(workers.length, 2);
    assert.deepEqual(drone.position, [0, 2]);
  });
});


function lazySetup(script: readonly Call[] = [], behaviors: Array<"ready" | "error" | "never"> = [], stopAckTimeoutMs = 1_500) {
  const drone = new DroneController({ width: 5, height: 5 });
  const animator = new ManualAnimator();
  animator.autoFinish = true;
  const workers: ScriptedWorker[] = [];
  let isolated = true;
  const runtime = new PythonRuntimeController({
    drone, animator, stopAckTimeoutMs,
    workerFactory: () => {
      const worker = new ScriptedWorker(script);
      worker.initializeBehavior = behaviors[workers.length] ?? "ready";
      workers.push(worker);
      return worker as unknown as Worker;
    },
    readEnvironment: () => ({ crossOriginIsolated: isolated, sharedArrayBuffer: isolated, secureContext: true, protocol: "http:", hostname: "127.0.0.1", topLevel: true, mode: "test" }),
    probeHeaders: async () => ({ coop: null, coep: null }),
  });
  const statuses: PythonRuntimeStatus[] = [runtime.getRuntimeSnapshot().status];
  runtime.subscribeRuntime(() => statuses.push(runtime.getRuntimeSnapshot().status));
  return { runtime, workers, statuses, drone, setIsolated: (value: boolean) => { isolated = value; } };
}

describe("PythonRuntimeController: preload", () => {
  it("starts not-loaded, loads in the background, and becomes ready without any Run", async () => {
    const { runtime, workers, statuses } = lazySetup();
    assert.equal(runtime.getRuntimeSnapshot().status, "not-loaded");
    assert.equal(workers.length, 0, "constructing the controller does not start a worker");
    await runtime.preload();
    assert.equal(runtime.getRuntimeSnapshot().status, "ready");
    assert.deepEqual(statuses, ["not-loaded", "loading", "ready"]);
    assert.equal(runtime.getSnapshot().state, "idle", "preloading is not program execution");
    assert.equal(workers.length, 1);
  });

  it("is idempotent: repeated and concurrent calls share one load and one worker", async () => {
    const { runtime, workers } = lazySetup();
    const first = runtime.preload();
    const second = runtime.preload();
    assert.equal(first, second, "concurrent calls share the same promise");
    await Promise.all([first, second, runtime.preload()]);
    await runtime.preload();
    assert.equal(workers.length, 1);
  });

  it("a Run during preload waits for the same load, then executes (no second worker)", async () => {
    const { runtime, workers } = lazySetup([["move", "up"]], ["never"]);
    const preload = runtime.preload();
    const run = runtime.run("move(North)");
    await tick();
    assert.equal(runtime.getSnapshot().state, "loading");
    assert.match(runtime.getSnapshot().message ?? "", /Waiting for Python/);
    assert.equal(workers[0].runs.length, 0, "nothing is sent to the worker before it is ready");
    workers[0].becomeReady();
    await preload;
    assert.equal(await run, "completed");
    assert.equal(workers.length, 1);
    assert.deepEqual(runtime.getSnapshot().position, [0, 1]);
  });

  it("a Run after preload starts immediately, and the worker is reused (never terminated) across Runs", async () => {
    const { runtime, workers } = lazySetup([["move", "up"]]);
    await runtime.preload();
    const run = runtime.run("...");
    assert.equal(runtime.getSnapshot().state, "running", "no loading phase when already ready");
    assert.equal(await run, "completed");
    assert.equal(await runtime.run("..."), "completed");
    assert.equal(workers.length, 1);
    assert.equal(workers[0].terminated, false);
    assert.equal(workers[0].runs.length, 2);
  });

  it("a failed preload reports an error status and can be retried with a fresh worker", async () => {
    const { runtime, workers, statuses } = lazySetup([], ["error", "ready"]);
    await assert.rejects(runtime.preload(), /Could not load Pyodide/);
    assert.equal(runtime.getRuntimeSnapshot().status, "error");
    assert.match(runtime.getRuntimeSnapshot().error ?? "", /Failed to fetch/);
    assert.equal(workers[0].terminated, true);
    await runtime.preload();
    assert.equal(runtime.getRuntimeSnapshot().status, "ready");
    assert.equal(runtime.getRuntimeSnapshot().error, null);
    assert.deepEqual(statuses, ["not-loaded", "loading", "error", "loading", "ready"]);
    assert.equal(workers.length, 2);
  });

  it("a Run after a failed preload retries the load by itself", async () => {
    const { runtime, workers } = lazySetup([], ["error", "ready"]);
    await assert.rejects(runtime.preload());
    assert.equal(await runtime.run("pass"), "completed");
    assert.equal(workers.length, 2);
  });

  it("missing isolation is an error status with the diagnostic, and fixing the page lets a retry succeed", async () => {
    const { runtime, workers, setIsolated } = lazySetup();
    setIsolated(false);
    await assert.rejects(runtime.preload(), /Cross-Origin-Opener-Policy/);
    assert.equal(runtime.getRuntimeSnapshot().status, "error");
    assert.equal(workers.length, 0);
    setIsolated(true);
    await runtime.preload();
    assert.equal(runtime.getRuntimeSnapshot().status, "ready");
  });

  it("Stop while a Run waits for preload ends the Run at once and does not cancel the load", async () => {
    const { runtime, workers } = lazySetup([], ["never"]);
    const preload = runtime.preload();
    const run = runtime.run("pass");
    await tick();
    runtime.stop();
    assert.equal(await run, "stopped");
    assert.equal(runtime.getRuntimeSnapshot().status, "loading");
    workers[0].becomeReady();
    await preload;
    assert.equal(runtime.getRuntimeSnapshot().status, "ready");
    assert.equal(workers[0].runs.length, 0, "the stopped program was never sent to the worker");
    assert.equal(await runtime.run("pass"), "completed");
    assert.equal(workers.length, 1);
  });

  it("Step pauses after each Game API call and resumes to completion", async () => {
    const { runtime } = lazySetup([["move", "up"], ["move", "up"]]);
    await runtime.preload();
    const run = runtime.run("for _ in range(2): move(North)", { stepMode: true });
    for (let attempt = 0; attempt < 20 && runtime.getSnapshot().state !== "paused"; attempt += 1) await tick();
    assert.equal(runtime.getSnapshot().state, "paused");
    assert.equal(runtime.getSnapshot().actionsCompleted, 1);
    runtime.step();
    for (let attempt = 0; attempt < 20 && (runtime.getSnapshot().state !== "paused" || runtime.getSnapshot().actionsCompleted < 2); attempt += 1) await tick();
    assert.equal(runtime.getSnapshot().state, "paused");
    assert.equal(runtime.getSnapshot().actionsCompleted, 2);
    runtime.step();
    assert.equal(await run, "completed");
  });

  it("Stop releases a worker paused in Step mode", async () => {
    const { runtime } = lazySetup([["move", "up"]]);
    await runtime.preload();
    const run = runtime.run("move(North)", { stepMode: true });
    for (let attempt = 0; attempt < 20 && runtime.getSnapshot().state !== "paused"; attempt += 1) await tick();
    assert.equal(runtime.getSnapshot().state, "paused");
    runtime.stop();
    assert.equal(await run, "stopped");
    assert.equal(runtime.getSnapshot().state, "stopped");
  });

  it("repeated Stop is idempotent and automatically reloads a worker that never acknowledges", async () => {
    const { runtime, workers } = lazySetup([], [], 10);
    await runtime.preload();
    workers[0].hangRuns = true;
    const run = runtime.run("while True: pass");
    await tick();
    for (let index = 0; index < 10; index += 1) runtime.stop();
    assert.equal(await run, "stopped");
    assert.equal(workers[0].terminated, true);

    for (let attempt = 0; attempt < 20 && runtime.getRuntimeSnapshot().status !== "ready"; attempt += 1) await tick();
    assert.equal(runtime.getRuntimeSnapshot().status, "ready", "a replacement interpreter is loaded automatically");
    assert.equal(workers.length, 2, "recovery creates exactly one replacement worker");

    assert.equal(await runtime.run("print('recovered')"), "completed");
    assert.equal(workers.length, 2, "the next Run reuses the recovered worker");
  });

  it("stop() keeps the interpreter: the worker survives a Stop and serves the next Run", async () => {
    const { runtime, workers } = lazySetup([["move", "up"]]);
    await runtime.preload();
    runtime.stop();
    assert.equal(workers[0].terminated, false);
    assert.equal(runtime.getRuntimeSnapshot().status, "ready");
  });
});

describe("PythonRuntimeController: dispose", () => {
  it("dispose during preload cancels it: not-loaded, worker terminated, late 'ready' ignored, and a new preload works", async () => {
    const { runtime, workers } = lazySetup([], ["never", "ready"]);
    const preload = runtime.preload();
    runtime.dispose();
    await assert.rejects(preload, /disposed/);
    assert.equal(runtime.getRuntimeSnapshot().status, "not-loaded");
    assert.equal(workers[0].terminated, true);
    workers[0].becomeReady(); // the old worker answers after disposal
    await tick();
    assert.equal(runtime.getRuntimeSnapshot().status, "not-loaded", "stale messages never resurrect a disposed runtime");
    await runtime.preload();
    assert.equal(workers.length, 2);
    assert.equal(runtime.getRuntimeSnapshot().status, "ready");
  });

  it("dispose while ready terminates the worker, and dispose is idempotent", async () => {
    const { runtime, workers } = lazySetup();
    await runtime.preload();
    runtime.dispose();
    runtime.dispose();
    assert.equal(workers[0].terminated, true);
    assert.equal(runtime.getRuntimeSnapshot().status, "not-loaded");
  });

  it("dispose during a Run ends the Run and releases a worker blocked on an animation", async () => {
    const drone = new DroneController({ width: 5, height: 5 });
    const animator = new ManualAnimator();
    const workers: ScriptedWorker[] = [];
    const runtime = new PythonRuntimeController({
      drone, animator, isCrossOriginIsolated: () => true,
      workerFactory: () => { const worker = new ScriptedWorker([["move", "up"]]); workers.push(worker); return worker as unknown as Worker; },
    });
    const run = runtime.run("...");
    await tick(); await tick();
    runtime.dispose();
    assert.equal(await run, "stopped");
    assert.equal(peekRpcStatus(workers[0].controls[0]), RPC_STOPPED);
    assert.equal(workers[0].terminated, true);
  });

  it("a Run that starts while another is active is refused without touching the worker", async () => {
    const { runtime, workers } = lazySetup([], ["never"]);
    const first = runtime.run("pass");
    assert.equal(await runtime.run("pass"), "busy");
    workers[0].becomeReady();
    assert.equal(await first, "completed");
    assert.equal(workers[0].runs.length, 1);
  });
});

describe("runtime lifecycle (React mount/unmount, Strict Mode)", () => {
  function fakeTimers() {
    const queue: Array<() => void> = [];
    let cleared = 0;
    return {
      scheduler: {
        setTimeout: (callback: () => void) => { queue.push(callback); return queue.length - 1; },
        clearTimeout: (handle: unknown) => { cleared += 1; queue[handle as number] = () => {}; },
      },
      flush: () => { while (queue.length) queue.shift()!(); },
      get cleared() { return cleared; },
    };
  }

  it("Strict Mode (mount, simulated unmount, mount) creates one worker and never disposes it", async () => {
    const { runtime, workers } = lazySetup();
    const timers = fakeTimers();
    const lifecycle = createRuntimeLifecycle(runtime, timers.scheduler);
    const cleanup1 = lifecycle.mount();
    cleanup1();
    const cleanup2 = lifecycle.mount();
    timers.flush();
    await runtime.preload();
    assert.equal(workers.length, 1);
    assert.equal(workers[0].terminated, false);
    assert.equal(runtime.getRuntimeSnapshot().status, "ready");
    assert.equal(timers.cleared, 1, "the pending disposal was cancelled by the remount");
    void cleanup2;
  });

  it("a real unmount stops the program and disposes the worker", async () => {
    const { runtime, workers } = lazySetup();
    const timers = fakeTimers();
    const cleanup = createRuntimeLifecycle(runtime, timers.scheduler).mount();
    await runtime.preload();
    cleanup();
    assert.equal(workers[0].terminated, false, "disposal is deferred to the next macrotask");
    timers.flush();
    assert.equal(workers[0].terminated, true);
    assert.equal(runtime.getRuntimeSnapshot().status, "not-loaded");
  });

  it("unmounting while preload is still running does not leave a worker or an unhandled rejection", async () => {
    const { runtime, workers } = lazySetup([], ["never"]);
    const timers = fakeTimers();
    const cleanup = createRuntimeLifecycle(runtime, timers.scheduler).mount();
    cleanup();
    timers.flush();
    await tick();
    assert.equal(workers[0].terminated, true);
    assert.equal(runtime.getRuntimeSnapshot().status, "not-loaded");
  });

  it("a failed preload on mount is swallowed by the lifecycle and surfaces as status", async () => {
    const { runtime } = lazySetup([], ["error"]);
    createRuntimeLifecycle(runtime, fakeTimers().scheduler).mount();
    await tick(); await tick();
    assert.equal(runtime.getRuntimeSnapshot().status, "error");
  });
});
