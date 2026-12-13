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
