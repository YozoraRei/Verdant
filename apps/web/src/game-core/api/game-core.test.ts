import assert from "node:assert/strict";
import test from "node:test";
import { GameCore } from "./game-core.ts";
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
