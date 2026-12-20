import assert from "node:assert/strict";
import test from "node:test";
import { FarmState } from "./farm-state.ts";

test("harvest does not remove or reward a crop before it is fully grown", () => {
  const farm = new FarmState({ width: 2, height: 2 }, { hay: 512, wood: 512 }, { random: () => 0 });
  farm.tillAt([0, 0]);
  assert.deepEqual(farm.plantAt([0, 0], "carrot"), { planted: true });

  const before = farm.getSnapshot().inventory.carrot;
  const result = farm.harvestAt([0, 0]);

  assert.deepEqual(result, { harvested: false });
  assert.equal(farm.entityAt([0, 0])?.type, "carrot");
  assert.equal(farm.getSnapshot().inventory.carrot, before);
});

test("harvest rewards a crop after its full growth duration", () => {
  const farm = new FarmState({ width: 2, height: 2 }, { hay: 512, wood: 512 }, { random: () => 0 });
  farm.tillAt([0, 0]);
  farm.plantAt([0, 0], "carrot");
  farm.advance(96);

  assert.equal(farm.canHarvestAt([0, 0]), true);
  const before = farm.getSnapshot().inventory.carrot;
  const result = farm.harvestAt([0, 0]);

  assert.equal(result.harvested, true);
  assert.equal(farm.getSnapshot().inventory.carrot, before + 1);
});
