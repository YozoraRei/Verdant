import assert from "node:assert/strict";
import testCase from "node:test";
import { FarmState } from "./farm-state.ts";

testCase("timed actions finish on world ticks, in commit order", async () => {
  const farm = new FarmState({ width: 4, height: 4 });
  farm.actionTiming = true;
  const order: string[] = [];
  const signal = new AbortController().signal;
  const all = Promise.all(["a", "b"].map(name => farm.waitWorldTicks(3, signal).then(() => order.push(name))));
  farm.advance(2);
  await Promise.resolve();
  assert.deepEqual(order, []);
  farm.advance(1);
  await all;
  assert.deepEqual(order, ["a", "b"]);
});
