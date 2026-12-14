import assert from "node:assert/strict";
import test from "node:test";
import { FarmState } from "./farm-state.ts";

const bounds = { width: 8, height: 8 };
const carrotStock = { hay: 512, wood: 512 };

function plantCarrot(extra: { water?: number; fertilizer?: number } = {}): FarmState {
  const farm = new FarmState(bounds, {
    ...carrotStock,
    water: extra.water ?? 0,
    fertilizer: extra.fertilizer ?? 0,
  }, { random: () => 0 });
  farm.tillAt([0, 0]);
  assert.equal(farm.plantAt([0, 0], "carrot").planted, true);
  return farm;
}

test("water accelerates crop growth and cannot exceed the maximum water level", () => {
  const dry = plantCarrot();
  const watered = plantCarrot({ water: 4 });

  assert.equal(watered.useItemAt([0, 0], "water", 4), true);
  assert.equal(watered.waterAt([0, 0]), 1);

  dry.advance(1);
  watered.advance(1);

  const dryProgress = dry.entityAt([0, 0])!.growthProgressTicks;
  const wetProgress = watered.entityAt([0, 0])!.growthProgressTicks;
  assert.ok(wetProgress > dryProgress, `expected watered growth > dry growth, got ${wetProgress} <= ${dryProgress}`);

  assert.equal(watered.useItemAt([0, 0], "water", 1), false);
  assert.equal(watered.itemCount("water"), 0);
  assert.equal(watered.waterAt([0, 0]) <= 1, true);
});

test("fertilizer advances an immature crop by its configured growth-time reduction", () => {
  const farm = plantCarrot({ fertilizer: 2 });
  const before = farm.entityAt([0, 0])!;
  assert.equal(before.growthProgressTicks, 0);
  assert.equal(farm.useItemAt([0, 0], "fertilizer", 1), true);

  const after = farm.entityAt([0, 0])!;
  assert.equal(after.growthProgressTicks, 40);
  assert.equal(after.mature, false);
  assert.equal(farm.itemCount("fertilizer"), 1);
});

test("harvesting an immature crop destroys it without granting resources", () => {
  const farm = plantCarrot();
  const result = farm.harvestAt([0, 0]);

  assert.equal(result.harvested, true);
  if (!result.harvested) return;
  assert.equal(result.destroyed, true);
  assert.deepEqual(result.gained, {});
  assert.equal(farm.itemCount("carrot"), 0);
  assert.equal(farm.entityAt([0, 0]), null);
});
