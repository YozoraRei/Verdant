import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DroneController } from "../drone/drone-controller.ts";
import type { Position } from "../drone/drone-state.ts";
import type { PythonWorkerInbound, PythonWorkerOutbound } from "./python-runtime-protocol.ts";
import { PythonRuntimeController } from "./python-runtime-controller.ts";

class FakeWorker {
  readonly #listeners = new Map<string, Array<(event: MessageEvent<PythonWorkerOutbound>) => void>>();
  control: Int32Array | null = null;

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (typeof listener !== "function") return;
    const list = this.#listeners.get(type) ?? [];
    list.push(listener as (event: MessageEvent<PythonWorkerOutbound>) => void);
    this.#listeners.set(type, list);
  }

  postMessage(message: PythonWorkerInbound): void {
    if (message.type === "initialize") {
      queueMicrotask(() => this.emit({ type: "ready", interruptBuffer: new SharedArrayBuffer(4) }));
      return;
    }
    const controlBuffer = new SharedArrayBuffer(8);
    this.control = new Int32Array(controlBuffer);
    queueMicrotask(() => this.emit({
      type: "action",
      runId: message.runId,
      action: { type: "move", direction: "up" },
      control: controlBuffer,
    }));
  }

  emit(message: PythonWorkerOutbound): void {
    const event = { data: message } as MessageEvent<PythonWorkerOutbound>;
    for (const listener of this.#listeners.get("message") ?? []) listener(event);
  }

  terminate(): void {}
}

class ManualAnimator {
  readonly calls: Position[] = [];
  #resolve: (() => void) | null = null;

  moveTo(target: Position, _durationMs: number, signal: AbortSignal): Promise<void> {
    this.calls.push(target);
    return new Promise(resolve => {
      this.#resolve = resolve;
      signal.addEventListener("abort", () => resolve(), { once: true });
    });
  }

  finish(): void {
    this.#resolve?.();
    this.#resolve = null;
  }
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

describe("PythonRuntimeController", () => {
  it("waits for the movement animation before replying to the Python Game API", async () => {
    const drone = new DroneController({ width: 5, height: 5 });
    const animator = new ManualAnimator();
    const worker = new FakeWorker();
    const runtime = new PythonRuntimeController({
      drone,
      animator,
      workerFactory: () => worker as unknown as Worker,
      isCrossOriginIsolated: () => true,
    });

    const run = runtime.run("move(North)");
    await tick();
    await tick();

    assert.deepEqual(drone.position, [0, 1]);
    assert.deepEqual(animator.calls, [[0, 1]]);
    assert.equal(Atomics.load(worker.control!, 0), 0, "the worker must remain blocked while animation is pending");

    animator.finish();
    await tick();
    assert.equal(Atomics.load(worker.control!, 0), 1, "the Game API call is released after animation");

    worker.emit({ type: "completed", runId: 1 });
    assert.equal(await run, "completed");
    assert.deepEqual(runtime.getSnapshot().position, [0, 1]);
  });
});
