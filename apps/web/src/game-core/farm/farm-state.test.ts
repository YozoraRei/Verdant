import assert from "node:assert/strict";
import test from "node:test";
import { FarmState } from "./farm-state.ts";

const bounds = { width: 16, height: 16 };

test("Grass research doubles Hay yield while the base sandbox rule remains one Hay", () => {
  const baseFarm = new FarmState(bounds);
  const base = baseFarm.harvestAt([0, 0]);
  assert.equal(base.harvested, true);
  if (base.harvested) assert.deepEqual(base.gained, { hay: 1 });

  const researchedFarm = new FarmState(bounds, {}, { isUnlocked: node => node === "Grass" });
  const researched = researchedFarm.harvestAt([0, 0]);
  assert.equal(researched.harvested, true);
  if (researched.harvested) assert.deepEqual(researched.gained, { hay: 2 });
});

test("a beehive owns up to three bees and removes its colony when the hive is replaced", () => {
  const farm = new FarmState(bounds, {}, { random: () => 0 });
  assert.equal(farm.buildBeehiveAt([0, 0]), true);
  const hive = farm.getSnapshot().beehives[0];
  assert.ok(hive);
  assert.equal(farm.getSnapshot().bees.length, 1);

  assert.equal(farm.addBeeToBeehive(hive.id), true);
  assert.equal(farm.addBeeToBeehive(hive.id), true);
  assert.equal(farm.addBeeToBeehive(hive.id), false);
  assert.equal(farm.getSnapshot().bees.length, 3);

  assert.equal(farm.plantAt([0, 0], "bush").planted, true);
  assert.equal(farm.getSnapshot().beehives.length, 0);
  assert.equal(farm.getSnapshot().bees.length, 0);
});

test("autonomous bees forage flowers, pollinate crops and produce harvestable honey", () => {
  const farm = new FarmState(bounds, {}, { random: () => 0 });
  assert.equal(farm.buildBeehiveAt([0, 0]), true);
  assert.equal(farm.harvestAt([1, 0]).harvested, true);
  assert.equal(farm.tillAt([1, 0]), "soil");
  assert.equal(farm.plantAt([1, 0], "flower-red").planted, true);

  for (let tick = 0; tick < 200; tick += 1) farm.advanceRealtimeTick();

  const snapshot = farm.getSnapshot();
  assert.ok(snapshot.beehives[0].honey > 0);
  assert.equal(snapshot.tiles[1].entity?.type, "flower-red");
  assert.equal(snapshot.tiles[1].entity?.pollinated, true);

  const harvest = farm.harvestAt([0, 0]);
  assert.equal(harvest.harvested, true);
  if (harvest.harvested) assert.ok((harvest.gained.honey ?? 0) > 0);
  assert.equal(farm.itemCount("honey"), harvest.harvested ? harvest.gained.honey : 0);
});

test("Power doubles the current action speed and is captured before the final unit burns", () => {
  const farm = new FarmState(bounds, { power: 1 });
  assert.equal(farm.lastExecutionSpeedMultiplier, 1);

  farm.chargeExecutionTicks(200);
  assert.equal(farm.lastExecutionSpeedMultiplier, 2);
  assert.equal(farm.itemCount("power"), 1);

  farm.chargeExecutionTicks(5_800);
  assert.equal(farm.lastExecutionSpeedMultiplier, 2);
  assert.equal(farm.itemCount("power"), 0);

  farm.chargeExecutionTicks(200);
  assert.equal(farm.lastExecutionSpeedMultiplier, 1);
});
