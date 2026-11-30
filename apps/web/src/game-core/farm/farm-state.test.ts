import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FarmState } from "./farm-state.ts";

const BOUNDS = { width: 2, height: 2 };

describe("FarmState", () => {
  it("starts as grassland with fully grown grass and an empty inventory", () => {
    const farm = new FarmState(BOUNDS);
    for (const position of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      assert.equal(farm.groundAt(position), "grassland");
      assert.equal(farm.entityAt(position)?.type, "grass");
      assert.equal(farm.canHarvestAt(position), true);
    }
    assert.equal(farm.itemCount("hay"), 0);
  });

  it("harvests mature grass, pays the yield, and regrows grass that needs time to mature", () => {
    const farm = new FarmState(BOUNDS);
    assert.deepEqual(farm.harvestAt([0, 0]), { harvested: true, entity: "grass", gained: { hay: 1 } });
    assert.equal(farm.itemCount("hay"), 1);
    assert.equal(farm.entityAt([0, 0])?.type, "grass");
    assert.equal(farm.canHarvestAt([0, 0]), false, "new grass is still growing");
    assert.deepEqual(farm.harvestAt([0, 0]), { harvested: false });
    assert.equal(farm.itemCount("hay"), 1, "a refused harvest must not change the inventory");
    farm.advance(3);
    assert.equal(farm.canHarvestAt([0, 0]), true);
  });

  it("tills grassland to soil (clearing the entity) and back", () => {
    const farm = new FarmState(BOUNDS);
    assert.equal(farm.tillAt([1, 1]), "soil");
    assert.equal(farm.groundAt([1, 1]), "soil");
    assert.equal(farm.entityAt([1, 1]), null);
    assert.equal(farm.tillAt([1, 1]), "grassland");
    assert.equal(farm.entityAt([1, 1])?.type, "grass");
  });

  it("plants carrots only on empty soil and only when affordable", () => {
    const farm = new FarmState(BOUNDS, { hay: 3 });
    assert.deepEqual(farm.plantAt([0, 0], "carrot"), { planted: false, reason: "occupied" });
    farm.tillAt([0, 0]);
    assert.deepEqual(farm.plantAt([0, 0], "carrot"), { planted: true });
    assert.equal(farm.itemCount("hay"), 1, "planting a carrot costs 2 hay");
    assert.deepEqual(farm.plantAt([0, 0], "carrot"), { planted: false, reason: "occupied" });
    farm.tillAt([1, 0]);
    assert.deepEqual(farm.plantAt([1, 0], "carrot"), { planted: false, reason: "cannot-afford" });
    assert.equal(farm.itemCount("hay"), 1, "a refused plant must not spend anything");
  });

  it("rejects planting on the wrong ground", () => {
    const farm = new FarmState(BOUNDS, { hay: 10 });
    farm.tillAt([0, 0]);
    assert.deepEqual(farm.plantAt([0, 0], "grass"), { planted: false, reason: "wrong-ground" });
    assert.equal(farm.itemCount("hay"), 10);
  });

  it("grows carrots over ticks and yields carrots when harvested", () => {
    const farm = new FarmState(BOUNDS, { hay: 2 });
    farm.tillAt([0, 0]);
    farm.plantAt([0, 0], "carrot");
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(5);
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(1);
    assert.equal(farm.canHarvestAt([0, 0]), true);
    assert.deepEqual(farm.harvestAt([0, 0]), { harvested: true, entity: "carrot", gained: { carrot: 2 } });
    assert.equal(farm.entityAt([0, 0]), null, "harvested carrots leave an empty soil tile");
    assert.equal(farm.itemCount("carrot"), 2);
  });

  it("publishes a new immutable snapshot on every change", () => {
    const farm = new FarmState(BOUNDS);
    let notifications = 0;
    farm.subscribe(() => { notifications += 1; });
    const before = farm.getSnapshot();
    farm.harvestAt([0, 0]);
    const after = farm.getSnapshot();
    assert.notEqual(before, after);
    assert.equal(before.inventory.hay, 0, "old snapshots are not mutated");
    assert.equal(after.inventory.hay, 1);
    assert.equal(notifications, 1);
  });

  it("refuses out-of-farm tiles and invalid time steps", () => {
    const farm = new FarmState(BOUNDS);
    assert.throws(() => farm.groundAt([2, 0]), RangeError);
    assert.throws(() => farm.advance(-1), RangeError);
    assert.throws(() => farm.advance(1.5), RangeError);
  });
});
