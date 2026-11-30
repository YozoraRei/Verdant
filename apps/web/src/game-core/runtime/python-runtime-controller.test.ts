import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { GameApiResponse } from "../api/api-types.ts";
import type { EffectAnimator } from "../api/game-animator.ts";
import { DroneController } from "../drone/drone-controller.ts";
import type { Position } from "../drone/drone-state.ts";
import { FarmState } from "../farm/farm-state.ts";
import { ProgressionState } from "../progression/progression-state.ts";
import type { PythonWorkerInbound, PythonWorkerOutbound } from "./python-runtime-protocol.ts";
import { PythonRuntimeController } from "./python-runtime-controller.ts";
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
    void this.#play(message.runId);
  }

  async #play(runId: number): Promise<void> {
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

  moveTo(target: Position, _durationMs: number, signal: AbortSignal): Promise<void> {
    this.moves.push(target);
    return this.#hold(signal);
  }
  playEffect(effect: { kind: string }, signal: AbortSignal): Promise<void> {
    this.effects.push(effect.kind);
    return this.#hold(signal);
  }
  #hold(signal: AbortSignal): Promise<void> {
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
    assert.equal(farm.tick, 3, "three actions, two free queries");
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
    assert.equal(farm.tick, 1);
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
    assert.equal(farm.tick, 2);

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
