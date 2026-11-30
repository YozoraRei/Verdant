import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RPC_PAYLOAD_CAPACITY, RPC_PENDING, RPC_STOPPED, createRpcBuffer, peekRpcStatus, signalRpcStopped, waitForRpcResponse,
  writeRpcResponse,
} from "./rpc-channel.ts";

describe("rpc channel", () => {
  it("starts pending and a worker that waits with a short timeout reports a timeout", () => {
    const buffer = createRpcBuffer();
    assert.equal(peekRpcStatus(buffer), RPC_PENDING);
    assert.deepEqual(waitForRpcResponse(buffer, 5), { kind: "timeout" });
  });

  it("round-trips every value type, including text, null and false", () => {
    for (const value of [true, false, 0, 42, "grass", "weird-substance", null, "ünïcode ✓"]) {
      const buffer = createRpcBuffer();
      writeRpcResponse(buffer, { ok: true, value });
      assert.deepEqual(waitForRpcResponse(buffer, 0), { kind: "response", response: { ok: true, value } });
    }
  });

  it("round-trips errors", () => {
    const buffer = createRpcBuffer();
    writeRpcResponse(buffer, { ok: false, error: { code: "locked", message: 'harvest() is locked. Research "Grass" to unlock it.' } });
    assert.deepEqual(waitForRpcResponse(buffer, 0), {
      kind: "response",
      response: { ok: false, error: { code: "locked", message: 'harvest() is locked. Research "Grass" to unlock it.' } },
    });
  });

  it("keeps oversized error replies valid by shortening the message", () => {
    const buffer = createRpcBuffer();
    writeRpcResponse(buffer, { ok: false, error: { code: "internal", message: "x".repeat(RPC_PAYLOAD_CAPACITY * 2) } });
    const result = waitForRpcResponse(buffer, 0);
    assert.equal(result.kind, "response");
    assert.equal(result.kind === "response" && result.response.ok, false);
  });

  it("signals Stop", () => {
    const buffer = createRpcBuffer();
    signalRpcStopped(buffer);
    assert.equal(peekRpcStatus(buffer), RPC_STOPPED);
    assert.deepEqual(waitForRpcResponse(buffer, 0), { kind: "stopped" });
  });

  it("wakes a thread that is blocked in Atomics.wait", async () => {
    const { Worker } = await import("node:worker_threads");
    const buffer = createRpcBuffer();
    const source = `
      const { parentPort, workerData } = require("node:worker_threads");
      const header = new Int32Array(workerData, 0, 2);
      parentPort.postMessage("blocked");
      const waited = Atomics.wait(header, 0, 0, 5000);
      parentPort.postMessage({ waited, status: Atomics.load(header, 0) });
    `;
    const worker = new Worker(source, { eval: true, workerData: buffer });
    const messages: unknown[] = [];
    const finished = new Promise<void>(resolve => worker.on("message", message => {
      messages.push(message);
      if (message === "blocked") setTimeout(() => writeRpcResponse(buffer, { ok: true, value: 1 }), 50);
      else resolve();
    }));
    await finished;
    await worker.terminate();
    assert.deepEqual(messages[1], { waited: "ok", status: 1 });
  });
});
