import assert from "node:assert/strict";
import test from "node:test";
import { ProgressionState, INITIAL_UNLOCKED_NODES, researchCost } from "./progression-state.ts";
import { RESEARCH_NODES } from "./research-tree.ts";
import { ITEM_IDS } from "../farm/items.ts";

test("player progression starts at the research root rather than unlocking the entire tree", () => {
  const progression = new ProgressionState();
  assert.deepEqual([...progression.getSnapshot().unlocked], INITIAL_UNLOCKED_NODES);
  assert.deepEqual(INITIAL_UNLOCKED_NODES, ["Loops"]);
  assert.equal(progression.status("Speed"), "available");
  assert.equal(progression.status("Expand"), "locked");
});

test("research costs parse every displayed resource into inventory identifiers", () => {
  for (const node of RESEARCH_NODES) {
    const cost = researchCost(node.id);
    for (const [item, amount] of Object.entries(cost)) {
      assert.ok(ITEM_IDS.includes(item as (typeof ITEM_IDS)[number]), `Unknown resource ${item} in ${node.id}`);
      assert.ok(Number.isInteger(amount) && amount > 0, `Invalid cost for ${node.id}`);
    }
    if (node.id === "Loops") assert.deepEqual(cost, {});
    else assert.ok(Object.keys(cost).length > 0, `Research ${node.id} has no parsed cost`);
  }
  assert.deepEqual(researchCost("Speed"), { hay: 20 });
  assert.deepEqual(researchCost("Auto_Unlock"), { pumpkin: 5_000 });
  assert.deepEqual(researchCost("Megafarm"), { gold: 2_000 });
  assert.deepEqual(researchCost("Mazes"), { "weird-substance": 1_000 });
});

test("research requires its parent and deducts resources only after affordability validation", () => {
  const progression = new ProgressionState();
  let hay = 200;
  const spend = (cost: { hay?: number }) => {
    if (hay < (cost.hay ?? 0)) return false;
    hay -= cost.hay ?? 0;
    return true;
  };

  const blocked = progression.unlock("Expand", { hay }, spend);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.reason, "parent-locked");
  assert.equal(hay, 200);

  const speed = progression.unlock("Speed", { hay }, spend);
  assert.equal(speed.ok, true);
  assert.equal(hay, 180);
  assert.equal(progression.isUnlocked("Speed"), true);

  const expand = progression.unlock("Expand", { hay }, spend);
  assert.equal(expand.ok, true);
  assert.equal(hay, 150);
  assert.equal(progression.isUnlocked("Expand"), true);
});

test("insufficient resources do not mutate progression or spend partial inventory", () => {
  const progression = new ProgressionState();
  let hay = 19;
  const result = progression.unlock("Speed", { hay }, cost => {
    if (hay < (cost.hay ?? 0)) return false;
    hay -= cost.hay ?? 0;
    return true;
  });

  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "insufficient-resources");
  assert.equal(hay, 19);
  assert.equal(progression.isUnlocked("Speed"), false);
});

test("repeated purchases are idempotent and do not charge twice", () => {
  const progression = new ProgressionState();
  let hay = 20;
  const spend = (cost: { hay?: number }) => {
    if (hay < (cost.hay ?? 0)) return false;
    hay -= cost.hay ?? 0;
    return true;
  };
  assert.equal(progression.unlock("Speed", { hay }, spend).ok, true);
  const repeated = progression.unlock("Speed", { hay }, spend);
  assert.deepEqual(repeated, { ok: true, alreadyUnlocked: true, spent: {} });
  assert.equal(hay, 0);
});

test("farm inventory spending is atomic and publishes the resulting balance", async () => {
  const { FarmState } = await import("../farm/farm-state.ts");
  const farm = new FarmState({ width: 16, height: 16 }, { hay: 20, wood: 5 });
  assert.equal(farm.spendItems({ hay: 21, wood: 1 }), false);
  assert.equal(farm.itemCount("hay"), 20);
  assert.equal(farm.itemCount("wood"), 5);

  let notifications = 0;
  const unsubscribe = farm.subscribe(() => { notifications += 1; });
  assert.equal(farm.spendItems({ hay: 10, wood: 5 }), true);
  assert.equal(farm.itemCount("hay"), 10);
  assert.equal(farm.itemCount("wood"), 0);
  assert.equal(notifications, 1);
  unsubscribe();
});
