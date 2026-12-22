import assert from "node:assert/strict";
import test from "node:test";
import { FarmState } from "./farm-state.ts";

const bounds = { width: 4, height: 4 };
const ripeFarm = () => {
  const farm = new FarmState(bounds, { carrot: 1000 }, { random: () => 0.99 });
  for (let y = 0; y < 4; y += 1) for (let x = 0; x < 4; x += 1) { farm.tillAt([x, y]); farm.plantAt([x, y], "pumpkin"); }
  return farm;
};

test("pumpkin group cache follows ripening, harvest and clear", () => {
  const farm = ripeFarm();
  assert.equal(farm.pumpkinSideAt([0, 0]), 1);
  farm.advance(100);
  assert.equal(farm.pumpkinSideAt([0, 0]), 4);
  farm.harvestAt([0, 0]);
  assert.equal(farm.pumpkinSideAt([0, 0]), 1);
  const again = ripeFarm();
  again.advance(100);
  assert.equal(again.pumpkinSideAt([3, 3]), 4);
  again.clear();
  assert.equal(again.pumpkinSideAt([3, 3]), 1);
});

test("real-time ticks refresh the cache before the next publish", () => {
  const farm = ripeFarm();
  assert.equal(farm.pumpkinSideAt([0, 0]), 1);
  for (let tick = 0; tick < 100; tick += 1) farm.advanceRealtimeTick();
  assert.equal(farm.pumpkinSideAt([0, 0]), 4);
});

test("inventory snapshot keeps its identity until an amount changes", () => {
  const farm = new FarmState(bounds);
  const first = farm.getSnapshot();
  farm.advance(8);
  assert.notEqual(farm.getSnapshot(), first);
  assert.equal(farm.getSnapshot().inventory, first.inventory);
  farm.harvestAt([0, 0]);
  assert.notEqual(farm.getSnapshot().inventory, first.inventory);
});
