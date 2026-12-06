import assert from "node:assert/strict";
import testCase from "node:test";
import { FarmState } from "./farm-state.ts";
import { createDefaultRegistry } from "../api/definitions.ts";

const bounds = { width: 16, height: 16 };

testCase("terrain transitions follow the exact till/puddle table and stay local", () => {
  const farm = new FarmState(bounds);
  assert.equal(farm.tillAt([0, 0]), "soil");
  assert.equal(farm.tillAt([0, 0]), "grassland");
  assert.equal(farm.puddleAt([0, 0]), "water");
  assert.equal(farm.tillAt([0, 0]), "soil");
  assert.equal(farm.puddleAt([0, 0]), "water");
  assert.equal(farm.puddleAt([0, 0]), "grassland");
  assert.equal(farm.groundAt([1, 0]), "grassland");
});

testCase("Rice enforces Water terrain and follows the crop growth/harvest lifecycle", () => {
  const farm = new FarmState(bounds);
  farm.tillAt([0, 0]);
  assert.equal(farm.plantAt([0, 0], "rice").planted, false);
  farm.puddleAt([0, 0]);
  assert.deepEqual(farm.plantAt([0, 0], "rice"), { planted: true });
  farm.advance(120);
  const rice = farm.harvestAt([0, 0]);
  assert.equal(rice.harvested, true);
  if (rice.harvested) assert.equal(rice.gained.rice, 1);
});
testCase("4x4 Barn and Henhouse footprints merge only when touching and enforce one species", () => {
  const farm = new FarmState(bounds);
  assert.equal(farm.buildAt([0, 0], "barn"), true);
  assert.equal(farm.buildAt([4, 0], "barn"), true); // edge-to-edge merge
  assert.equal(farm.buildAt([10, 0], "henhouse"), true); // separated from barn group
  assert.equal(farm.buildAt([5, 0], "henhouse"), false); // overlaps existing barn footprint
  const snapshot = farm.getSnapshot();
  assert.equal(snapshot.buildings.find(b => b.position[0] === 0)?.size, 2);
  assert.equal(snapshot.buildings.find(b => b.position[0] === 10)?.size, 1);
  assert.equal(farm.addAnimalAt([1, 1], "cow"), true); // any tile inside the 4x4 footprint
  assert.equal(farm.addAnimalAt([4, 0], "cow"), true);
  assert.equal(farm.addAnimalAt([1, 1], "sheep"), false); // one species per merged group
  assert.equal(farm.addAnimalAt([1, 1], "pig"), false);
  assert.equal(farm.addAnimalAt([1, 1], "chicken"), false);
  assert.equal(farm.addAnimalAt([10, 0], "duck"), true);
  assert.equal(farm.addAnimalAt([10, 0], "cow"), false);
  assert.equal(farm.getSnapshot().buildings.find(b => b.position[0] === 0)?.capacity, 4);
  assert.equal(farm.buildAt([0, 13], "barn"), false); // 4x4 footprint would exceed farm bounds
});
testCase("feeding consumes each species' food and production excludes Pig", () => {
  const farm = new FarmState(bounds, { hay: 2, carrot: 1, rice: 1 });
  farm.buildAt([0, 0], "barn");
  farm.buildAt([5, 0], "barn");
  farm.buildAt([10, 0], "barn");
  farm.buildAt([0, 5], "henhouse");
  farm.addAnimalAt([0, 0], "cow");
  farm.addAnimalAt([5, 0], "sheep");
  farm.addAnimalAt([10, 0], "pig");
  farm.addAnimalAt([0, 5], "chicken");
  assert.equal(farm.feedAt([0, 0]), true);
  assert.equal(farm.feedAt([5, 0]), true);
  assert.equal(farm.feedAt([10, 0]), true);
  assert.equal(farm.feedAt([0, 5]), true);
  assert.equal(farm.itemCount("hay"), 0);
  assert.equal(farm.itemCount("carrot"), 0);
  assert.equal(farm.itemCount("rice"), 0);
  farm.advance(600);
  assert.equal(farm.itemCount("milk"), 1);
  assert.equal(farm.itemCount("wool"), 1);
  assert.equal(farm.itemCount("eggs"), 1);
  assert.equal(farm.itemCount("pork"), 0);
  assert.equal(farm.slaughterAt([10, 0], "pig"), true);
  assert.equal(farm.itemCount("pork"), 1);
});

