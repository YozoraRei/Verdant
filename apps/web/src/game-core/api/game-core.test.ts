import assert from "node:assert/strict";
import test from "node:test";
import { GameCore, RunBudget } from "./game-core.ts";
import { createDefaultRegistry } from "./definitions.ts";
import { DEFAULT_FARM_BOUNDS } from "../farm/farm-bounds.ts";
import { FarmState } from "../farm/farm-state.ts";
import { DroneController } from "../drone/drone-controller.ts";
import { ProgressionState } from "../progression/progression-state.ts";

test("Game Core charges research costs and immediately applies API unlock gates", () => {
  const farm = new FarmState(DEFAULT_FARM_BOUNDS, { hay: 200 });
  const progression = new ProgressionState();
  const drone = new DroneController(DEFAULT_FARM_BOUNDS);
  const core = new GameCore({
    drone,
    farm,
    progression,
    registry: createDefaultRegistry(),
    animator: { play: async () => undefined },
  });

  assert.equal(core.isUnlocked({ kind: "research", node: "Expand" }), false);
  assert.equal(core.describeApis().find(api => api.name === "move")?.unlocked, false);

  assert.equal(core.unlockResearch("Speed").ok, true);
  assert.equal(core.unlockResearch("Expand").ok, true);
  assert.equal(core.isUnlocked({ kind: "research", node: "Expand" }), true);
  assert.equal(core.describeApis().find(api => api.name === "move")?.unlocked, true);
  assert.equal(farm.itemCount("hay"), 150);
});

test("Game Core refuses research purchases when parent or inventory requirements are not met", () => {
  const farm = new FarmState(DEFAULT_FARM_BOUNDS, { hay: 19 });
  const progression = new ProgressionState();
  const core = new GameCore({
    drone: new DroneController(DEFAULT_FARM_BOUNDS),
    farm,
    progression,
    registry: createDefaultRegistry(),
    animator: { play: async () => undefined },
  });

  const parentBlocked = core.unlockResearch("Expand");
  assert.equal(parentBlocked.ok, false);
  if (!parentBlocked.ok) assert.equal(parentBlocked.reason, "parent-locked");

  const insufficient = core.unlockResearch("Speed");
  assert.equal(insufficient.ok, false);
  if (!insufficient.ok) assert.equal(insufficient.reason, "insufficient-resources");
  assert.equal(farm.itemCount("hay"), 19);
  assert.equal(progression.isUnlocked("Speed"), false);
});

test("get_cost reports research costs and unlock() purchases nodes through Game Core", async () => {
  const farm = new FarmState(DEFAULT_FARM_BOUNDS, { hay: 20, pumpkin: 5_000 });
  const progression = new ProgressionState(["Loops", "Costs", "Auto_Unlock"]);
  const core = new GameCore({
    drone: new DroneController(DEFAULT_FARM_BOUNDS),
    farm,
    progression,
    registry: createDefaultRegistry(),
    animator: { play: async () => undefined },
  });
  const signal = new AbortController().signal;
  const budget = new RunBudget();

  const before = await core.call("get_cost", ["Speed"], { signal, budget });
  assert.deepEqual(before, { ok: true, value: { hay: 20 } });

  const purchased = await core.call("unlock", ["Speed"], { signal, budget });
  assert.deepEqual(purchased, { ok: true, value: true });
  assert.equal(progression.isUnlocked("Speed"), true);
  assert.equal(farm.itemCount("hay"), 0);

  const after = await core.call("get_cost", ["Speed"], { signal, budget });
  assert.deepEqual(after, { ok: true, value: {} });
});

test("unlock() returns False and charges one execution unit when prerequisites or resources are missing", async () => {
  const farm = new FarmState(DEFAULT_FARM_BOUNDS, { hay: 19 });
  const progression = new ProgressionState(["Loops", "Auto_Unlock"]);
  const core = new GameCore({
    drone: new DroneController(DEFAULT_FARM_BOUNDS),
    farm,
    progression,
    registry: createDefaultRegistry(),
    animator: { play: async () => undefined },
  });
  const result = await core.call("unlock", ["Speed"], {
    signal: new AbortController().signal,
    budget: new RunBudget(),
  });

  assert.deepEqual(result, { ok: true, value: false });
  assert.equal(farm.executionTick, 1);
  assert.equal(farm.itemCount("hay"), 19);
  assert.equal(progression.isUnlocked("Speed"), false);
});

test("clear resets the run clock, preserves inventory and charges its action cost", async () => {
  const farm = new FarmState(DEFAULT_FARM_BOUNDS, { hay: 12 });
  const progression = new ProgressionState();
  const core = new GameCore({
    drone: new DroneController(DEFAULT_FARM_BOUNDS),
    farm,
    progression,
    registry: createDefaultRegistry(),
    animator: { play: async () => undefined },
  });
  const budget = new RunBudget();
  farm.chargeExecutionTicks(500);

  const result = await core.call("clear", [], {
    signal: new AbortController().signal,
    budget,
  });

  assert.deepEqual(result, { ok: true, value: null });
  assert.equal(farm.executionTick, 200);
  assert.equal(budget.ticksSince(farm.executionTick), 200);
  assert.equal(farm.itemCount("hay"), 12);
});
