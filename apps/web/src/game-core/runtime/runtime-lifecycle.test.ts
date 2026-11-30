import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRuntimeLifecycle, type Scheduler } from "./runtime-lifecycle.ts";

describe("runtime lifecycle", () => {
  it("cancels the first cleanup when the same lifecycle remounts (React Strict Mode)", () => {
    let nextId = 0;
    const callbacks = new Map<number, () => void>();
    const scheduler: Scheduler = {
      setTimeout(callback) { const id = ++nextId; callbacks.set(id, callback); return id; },
      clearTimeout(handle) { callbacks.delete(handle as number); },
    };
    let preloads = 0;
    let stops = 0;
    let disposals = 0;
    const runtime = {
      preload: async () => { preloads += 1; },
      stop: () => { stops += 1; },
      dispose: () => { disposals += 1; },
    };

    // The hook stores one lifecycle in state, so Strict Mode setup/cleanup/setup
    // must exercise this exact same instance and its pending-dispose timer.
    const lifecycle = createRuntimeLifecycle(runtime, scheduler);
    const cleanupFirstMount = lifecycle.mount();
    cleanupFirstMount();
    const cleanupSecondMount = lifecycle.mount();

    for (const callback of callbacks.values()) callback();
    assert.equal(disposals, 0, "the simulated unmount must not dispose the reused worker");
    assert.equal(preloads, 2, "both mounts may request preload; the controller deduplicates it");
    assert.equal(stops, 1);

    cleanupSecondMount();
    for (const callback of [...callbacks.values()]) callback();
    assert.equal(disposals, 1, "a real unmount eventually disposes the worker");
    assert.equal(stops, 2);
  });
});
