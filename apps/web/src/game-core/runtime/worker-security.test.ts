import assert from "node:assert/strict";
import test from "node:test";
import { lockdownScope } from "../../workers/lockdown.ts";
import { clipOutput, createOutputLimiter, MAX_OUTPUT_CHARS, MAX_OUTPUT_PER_SECOND } from "../../workers/output-limit.ts";
import { isWorkerMessage } from "./worker-message-guard.ts";

test("lockdown shadows inherited capabilities too", () => {
  const proto = { fetch: () => 1 };
  const scope = Object.create(proto) as { fetch?: unknown };
  lockdownScope(scope, ["fetch"]);
  assert.equal(scope.fetch, undefined);
  assert.equal(proto.fetch, undefined);
  assert.throws(() => { "use strict"; Object.defineProperty(scope, "fetch", { value: 1 }); });
});

test("forged or malformed worker messages are rejected", () => {
  for (const bad of [null, "x", { type: "grant" }, { type: "stdout", runId: 1, text: {} }, { type: "stdout", runId: 1, text: "x".repeat(30_000) },
    { type: "cooperative-call", runId: 1, requestId: 1, droneId: 0, name: "move", args: [{}] },
    { type: "call", runId: 1, name: "move", args: [], control: {} }, { type: "completed", runId: -1 }]) {
    assert.equal(isWorkerMessage(bad), false, JSON.stringify(bad)?.slice(0, 80));
  }
  assert.equal(isWorkerMessage({ type: "cooperative-call", runId: 1, requestId: 1, droneId: 0, name: "move", args: ["north"] }), true);
});

test("output is clipped and throttled, then recovers", () => {
  let time = 0;
  const limit = createOutputLimiter(() => time += 0);
  time = 5000;
  const sent = Array.from({ length: MAX_OUTPUT_PER_SECOND + 50 }, () => limit("a")).filter(line => line !== null);
  assert.equal(sent.length, MAX_OUTPUT_PER_SECOND + 1);
  time = 7000;
  assert.equal(limit("b"), "b");
  assert.ok(clipOutput("x".repeat(100_000)).length < MAX_OUTPUT_CHARS + 30);
});

test("lockdown does not break other event targets", () => {
  const scope = new EventTarget();
  lockdownScope(scope, ["addEventListener"]);
  assert.equal((scope as { addEventListener?: unknown }).addEventListener, undefined);
  assert.equal(typeof new AbortController().signal.addEventListener, "function");
});
