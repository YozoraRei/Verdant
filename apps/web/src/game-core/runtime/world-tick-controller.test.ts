import assert from "node:assert/strict";
import test from "node:test";
import { WORLD_TICK_MS } from "../farm/ticks.ts";
import { WorldTickController } from "./world-tick-controller.ts";

test("large frame gaps retain every elapsed world tick across bounded catch-up batches", () => {
  let ticks = 0;
  const clock = new WorldTickController(() => { ticks += 1; }, 5);

  assert.equal(clock.advanceFrame(WORLD_TICK_MS * 20), 5);
  assert.equal(ticks, 5);

  assert.equal(clock.advanceFrame(0), 5);
  assert.equal(clock.advanceFrame(0), 5);
  assert.equal(clock.advanceFrame(0), 5);
  assert.equal(ticks, 20);
  assert.equal(clock.interpolationAlpha, 0);
});

test("reset discards accumulated time when the world is explicitly paused", () => {
  let ticks = 0;
  const clock = new WorldTickController(() => { ticks += 1; }, 2);

  clock.advanceFrame(WORLD_TICK_MS * 5);
  assert.equal(ticks, 2);
  clock.reset();
  assert.equal(clock.advanceFrame(0), 0);
  assert.equal(ticks, 2);
});
