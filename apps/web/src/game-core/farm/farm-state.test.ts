import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { giantPumpkinYield } from "./farm-entities.ts";
import { FarmState } from "./farm-state.ts";
import type { Inventory } from "./items.ts";
import type { RandomSource } from "./rng.ts";
import type { Position } from "../drone/drone-state.ts";

/** Scripted random source: returns the given values in order, then 0.5. */
const scripted = (...values: number[]): RandomSource => {
  let index = 0;
  return () => values[index++] ?? 0.5;
};
const ZERO: RandomSource = () => 0; // minimum growth time, 7 petals, size 0, pumpkins always die... see PUMPKIN_ALIVE
const petalsRoll = (petals: number) => (petals - 7 + 0.5) / 9;
const sizeRoll = (size: number) => (size + 0.5) / 10;
const secondsToTicks = (seconds: number) => Math.round(seconds * 400);

function soilFarm(side: number, inventory: Inventory, random: RandomSource = ZERO): FarmState {
  const farm = new FarmState({ width: side, height: side }, inventory, { random });
  for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) farm.tillAt([x, y]);
  return farm;
}
const positions = (side: number): Position[] => Array.from({ length: side * side }, (_, i) => [i % side, Math.floor(i / side)] as const);

describe("FarmState basics", () => {
  const BOUNDS = { width: 2, height: 2 };

  it("starts as grassland with fully grown grass and an empty inventory", () => {
    const farm = new FarmState(BOUNDS);
    for (const position of positions(2)) {
      assert.equal(farm.groundAt(position), "grassland");
      assert.equal(farm.entityAt(position)?.type, "grass");
      assert.equal(farm.canHarvestAt(position), true);
      assert.equal(farm.waterAt(position), 0);
    }
    assert.equal(farm.itemCount("hay"), 0);
  });

  it("harvests mature grass for hay; grass regrows in 0.5 s = 200 ticks", () => {
    const farm = new FarmState(BOUNDS);
    const result = farm.harvestAt([0, 0]);
    assert.deepEqual(result, { harvested: true, entity: "grass", gained: { hay: 1 }, destroyed: false, cleared: [[0, 0]] });
    assert.equal(farm.entityAt([0, 0])?.type, "grass");
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(199);
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(1);
    assert.equal(farm.canHarvestAt([0, 0]), true);
  });

  it("harvesting something that is not ready destroys it and pays nothing (TFWR)", () => {
    const farm = new FarmState(BOUNDS);
    farm.harvestAt([0, 0]);
    assert.deepEqual(farm.harvestAt([0, 0]), { harvested: true, entity: "grass", gained: {}, destroyed: true, cleared: [[0, 0]] });
    assert.equal(farm.itemCount("hay"), 1);
    assert.equal(farm.canHarvestAt([0, 0]), false, "new grass starts growing again");
  });

  it("tills grassland to soil (clearing the entity) and back to grassland with fresh grass", () => {
    const farm = new FarmState(BOUNDS);
    assert.equal(farm.tillAt([1, 1]), "soil");
    assert.equal(farm.entityAt([1, 1]), null);
    assert.equal(farm.tillAt([1, 1]), "grassland");
    assert.equal(farm.entityAt([1, 1])?.type, "grass");
  });

  it("refuses to plant when occupied, on the wrong ground, unaffordable, or not a plant", () => {
    const farm = new FarmState(BOUNDS, { hay: 512, wood: 512 }, { random: ZERO });
    assert.deepEqual(farm.plantAt([0, 0], "carrot"), { planted: false, reason: "wrong-ground" });
    assert.deepEqual(farm.plantAt([0, 0], "grass"), { planted: false, reason: "occupied" });
    farm.tillAt([0, 0]);
    assert.deepEqual(farm.plantAt([0, 0], "grass"), { planted: false, reason: "wrong-ground" });
    assert.deepEqual(farm.plantAt([0, 0], "carrot"), { planted: true });
    assert.equal(farm.itemCount("hay"), 0);
    assert.equal(farm.itemCount("wood"), 0);
    assert.deepEqual(farm.plantAt([0, 0], "carrot"), { planted: false, reason: "occupied" });
    farm.tillAt([1, 0]);
    assert.deepEqual(farm.plantAt([1, 0], "carrot"), { planted: false, reason: "cannot-afford" });
    for (const entity of ["hedge", "treasure", "apple", "dinosaur", "dead-pumpkin"] as const) {
      assert.deepEqual(farm.plantAt([1, 0], entity), { planted: false, reason: "unsupported" }, entity);
    }
  });

  it("refuses out-of-farm tiles and invalid time steps", () => {
    const farm = new FarmState(BOUNDS);
    assert.throws(() => farm.groundAt([2, 0]), RangeError);
    assert.throws(() => farm.advance(-1), RangeError);
    assert.throws(() => farm.advance(1.5), RangeError);
  });

  it("publishes a new immutable snapshot on every change, with game time", () => {
    const farm = new FarmState(BOUNDS);
    let notifications = 0;
    farm.subscribe(() => { notifications += 1; });
    const before = farm.getSnapshot();
    farm.harvestAt([0, 0]);
    farm.advance(400);
    const after = farm.getSnapshot();
    assert.notEqual(before, after);
    assert.equal(before.inventory.hay, 0);
    assert.equal(after.inventory.hay, 1);
    assert.equal(after.tick, 400);
    assert.ok(Math.abs(after.seconds - 1) < 1e-9);
    assert.equal(notifications, 2);
  });
});

describe("crops: growth, ground and yield", () => {
  it("bush: any ground, plantable over the grass, wood after 3.2-4.8 s", () => {
    for (const [roll, seconds] of [[0, 3.2], [0.999999, 4.8]] as const) {
      const farm = new FarmState({ width: 2, height: 2 }, {}, { random: scripted(roll) });
      assert.deepEqual(farm.plantAt([0, 0], "bush"), { planted: true });
      farm.advance(secondsToTicks(seconds) - 1);
      assert.equal(farm.canHarvestAt([0, 0]), false);
      farm.advance(1);
      assert.equal(farm.canHarvestAt([0, 0]), true);
      assert.equal(farm.harvestAt([0, 0]).harvested, true);
      assert.equal(farm.itemCount("wood"), 1);
      assert.equal(farm.entityAt([0, 0])?.type, "grass", "grass regrows on the emptied grassland");
    }
  });

  it("carrot: soil only, costs 512 hay + 512 wood, 4.8-7.2 s, one carrot", () => {
    const farm = soilFarm(2, { hay: 512, wood: 512 });
    assert.deepEqual(farm.plantAt([0, 0], "carrot"), { planted: true });
    farm.advance(secondsToTicks(4.8));
    assert.deepEqual(farm.harvestAt([0, 0]), { harvested: true, entity: "carrot", gained: { carrot: 1 }, destroyed: false, cleared: [[0, 0]] });
    assert.equal(farm.entityAt([0, 0]), null, "soil stays empty");
  });

  it("tree: any ground, 5 wood, 5.6-8.4 s", () => {
    const farm = new FarmState({ width: 3, height: 3 }, {}, { random: ZERO });
    farm.plantAt([1, 1], "tree");
    farm.advance(secondsToTicks(5.6));
    assert.deepEqual(farm.harvestAt([1, 1]).harvested && farm.itemCount("wood"), 5);
  });

  it("trees: growth time doubles for each neighbouring tree (north/east/south/west only)", () => {
    const farm = new FarmState({ width: 3, height: 3 }, {}, { random: ZERO });
    farm.plantAt([0, 0], "tree");
    farm.plantAt([1, 0], "tree"); // one neighbour each
    farm.plantAt([2, 2], "tree"); // diagonal to nothing, alone
    farm.advance(secondsToTicks(5.6));
    assert.equal(farm.canHarvestAt([2, 2]), true, "a lone tree takes the base time");
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(secondsToTicks(5.6) - 1); // total 2 x 5.6 s minus a tick
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(1);
    assert.equal(farm.canHarvestAt([0, 0]), true);
    assert.equal(farm.canHarvestAt([1, 0]), true);
  });

  it("trees on every tile of a 3x3 block: the centre has 4 neighbours and grows 16x slower", () => {
    const farm = new FarmState({ width: 3, height: 3 }, {}, { random: ZERO });
    for (const position of positions(3)) farm.plantAt(position, "tree");
    farm.advance(secondsToTicks(5.6 * 8)); // corners have 2 neighbours (x4), edges 3 (x8)
    assert.equal(farm.canHarvestAt([0, 0]), true);
    assert.equal(farm.canHarvestAt([1, 0]), true);
    assert.equal(farm.canHarvestAt([1, 1]), false);
    farm.advance(secondsToTicks(5.6 * 8));
    assert.equal(farm.canHarvestAt([1, 1]), true);
  });
});

describe("water, fertilizer, power and timed items", () => {
  it("one tank adds 0.25 water, capped at 1; the ground dries about 1% per second", () => {
    const farm = new FarmState({ width: 2, height: 2 }, { water: 6 });
    assert.equal(farm.useItemAt([0, 0], "water", 1), true);
    assert.equal(farm.waterAt([0, 0]), 0.25);
    assert.equal(farm.useItemAt([0, 0], "water", 5), true);
    assert.equal(farm.waterAt([0, 0]), 1);
    assert.equal(farm.itemCount("water"), 0);
    farm.advance(400);
    assert.ok(Math.abs(farm.waterAt([0, 0]) - 0.99) < 1e-6, String(farm.waterAt([0, 0])));
  });

  it("growth speed is 1x at water 0 and 5x at water 1", () => {
    const dry = soilFarm(2, { hay: 512, wood: 512 });
    dry.plantAt([0, 0], "carrot");
    const wet = soilFarm(2, { hay: 512, wood: 512, water: 4 });
    wet.plantAt([0, 0], "carrot");
    wet.useItemAt([0, 0], "water", 4);
    wet.advance(secondsToTicks(4.8 / 5) + 20); // ~0.96 s plus a little for the drying ground
    assert.equal(wet.canHarvestAt([0, 0]), true);
    dry.advance(secondsToTicks(4.8 / 5) + 20);
    assert.equal(dry.canHarvestAt([0, 0]), false);
  });

  it("fertilizer removes 2 s of remaining grow time and is not used up on nothing", () => {
    const farm = soilFarm(2, { hay: 512, wood: 512, fertilizer: 3 });
    assert.equal(farm.useItemAt([0, 0], "fertilizer", 1), false, "nothing growing");
    assert.equal(farm.itemCount("fertilizer"), 3);
    farm.plantAt([0, 0], "carrot"); // 4.8 s
    assert.equal(farm.useItemAt([0, 0], "fertilizer", 1), true);
    farm.advance(secondsToTicks(2.8) - 1);
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(1);
    assert.equal(farm.canHarvestAt([0, 0]), true);
    assert.equal(farm.useItemAt([0, 0], "fertilizer", 1), false, "already grown");
    assert.equal(farm.itemCount("fertilizer"), 2);
  });

  it("two fertilizers can finish a plant at once", () => {
    const farm = soilFarm(2, { hay: 512, wood: 512, fertilizer: 3 });
    farm.plantAt([0, 0], "carrot");
    assert.equal(farm.useItemAt([0, 0], "fertilizer", 3), true);
    assert.equal(farm.canHarvestAt([0, 0]), true);
  });

  it("items that cannot be used, or are out of stock, change nothing", () => {
    const farm = new FarmState({ width: 2, height: 2 }, { hay: 5 });
    assert.equal(farm.useItemAt([0, 0], "hay", 1), false);
    assert.equal(farm.useItemAt([0, 0], "water", 1), false);
    assert.equal(farm.itemCount("hay"), 5);
    assert.throws(() => farm.useItemAt([0, 0], "water", 0), RangeError);
  });

  it("water and fertilizer arrive every 10 s, but only once their research node is unlocked", () => {
    const unlocked = new Set<string>();
    const farm = new FarmState({ width: 2, height: 2 }, {}, { isUnlocked: node => unlocked.has(node) });
    farm.advance(4000);
    assert.equal(farm.itemCount("water"), 0);
    unlocked.add("Watering");
    farm.advance(3999);
    assert.equal(farm.itemCount("water"), 0);
    farm.advance(1);
    assert.equal(farm.itemCount("water"), 1);
    farm.advance(8000);
    assert.equal(farm.itemCount("water"), 3);
    assert.equal(farm.itemCount("fertilizer"), 0);
  });

  it("power doubles the speed (growth takes twice the ticks) and 1 power lasts 6000 ticks", () => {
    const farm = new FarmState({ width: 2, height: 2 }, { power: 1 });
    farm.harvestAt([0, 0]);
    farm.advance(399);
    assert.equal(farm.canHarvestAt([0, 0]), false, "0.5 s of game time now takes 400 ticks");
    farm.advance(1);
    assert.equal(farm.canHarvestAt([0, 0]), true);
    farm.advance(5600);
    assert.equal(farm.itemCount("power"), 0, "burnt after 6000 ticks");
    farm.harvestAt([0, 0]);
    farm.advance(200);
    assert.equal(farm.canHarvestAt([0, 0]), true, "back to normal speed");
  });
});

describe("pumpkins", () => {
  it("giant pumpkin yield: n^3 up to 5, 6*n^2 from 6", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 32].map(giantPumpkinYield), [1, 8, 27, 64, 125, 216, 294, 6144]);
    assert.throws(() => giantPumpkinYield(0), RangeError);
  });

  it("a lone pumpkin grows in 0.2-3.8 s and pays 1", () => {
    const farm = soilFarm(2, { carrot: 512 }, scripted(0, 0.9));
    farm.plantAt([0, 0], "pumpkin");
    farm.advance(secondsToTicks(0.2) - 1);
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(1);
    assert.deepEqual(farm.harvestAt([0, 0]), { harvested: true, entity: "pumpkin", gained: { pumpkin: 1 }, destroyed: false, cleared: [[0, 0]] });
  });

  it("about 1 in 5 pumpkins dies when it ripens; a dead pumpkin cannot be harvested for anything and is removed by planting", () => {
    const farm = soilFarm(2, { carrot: 1024 }, scripted(0, 0.1));
    farm.plantAt([0, 0], "pumpkin");
    farm.advance(secondsToTicks(0.2));
    assert.equal(farm.entityAt([0, 0])?.type, "dead-pumpkin");
    assert.equal(farm.canHarvestAt([0, 0]), false);
    assert.deepEqual(farm.plantAt([0, 0], "pumpkin"), { planted: true }, "planting replaces the dead pumpkin");
    assert.equal(farm.entityAt([0, 0])?.type, "pumpkin");
    // harvesting a dead pumpkin removes it for nothing
    const second = soilFarm(2, { carrot: 512 }, scripted(0, 0.1));
    second.plantAt([0, 0], "pumpkin");
    second.advance(80);
    assert.deepEqual(second.harvestAt([0, 0]), { harvested: true, entity: "dead-pumpkin", gained: {}, destroyed: true, cleared: [[0, 0]] });
    assert.equal(second.entityAt([0, 0]), null);
  });

  it("the death roll is exactly 20%", () => {
    for (const [roll, dies] of [[0.199, true], [0.2, false]] as const) {
      const farm = soilFarm(2, { carrot: 512 }, scripted(0, roll));
      farm.plantAt([0, 0], "pumpkin");
      farm.advance(80);
      assert.equal(farm.entityAt([0, 0])?.type === "dead-pumpkin", dies, String(roll));
    }
  });

  it("fully grown pumpkins in a square merge: harvesting one pays n^3 and clears the whole square", () => {
    const farm = soilFarm(3, { carrot: 512 * 4 }, scripted(0, 0, 0, 0, 0.9, 0.9, 0.9, 0.9));
    const square = positions(3).filter(([x, y]) => x < 2 && y < 2);
    for (const position of square) farm.plantAt(position, "pumpkin");
    farm.advance(80);
    assert.deepEqual(new Set(square.map(position => farm.measureAt(position))).size, 1, "one shared number per giant pumpkin");
    const result = farm.harvestAt([1, 1]);
    assert.deepEqual(result.harvested && result.gained, { pumpkin: 8 });
    assert.equal(result.harvested && result.cleared.length, 4);
    for (const position of square) assert.equal(farm.entityAt(position), null);
  });

  it("a whole 3x3 field is one 3x3 giant pumpkin (27); one dead pumpkin splits it", () => {
    const rolls = (deadIndex: number) => scripted(...Array(9).fill(0), ...Array.from({ length: 9 }, (_, i) => (i === deadIndex ? 0.1 : 0.9)));
    const all = soilFarm(3, { carrot: 512 * 9 }, rolls(-1));
    for (const position of positions(3)) all.plantAt(position, "pumpkin");
    all.advance(80);
    const full = all.harvestAt([2, 2]);
    assert.deepEqual(full.harvested && full.gained, { pumpkin: 27 });

    const split = soilFarm(3, { carrot: 512 * 9 }, rolls(8)); // the last planted tile, (2, 2), dies
    for (const position of positions(3)) split.plantAt(position, "pumpkin");
    split.advance(80);
    assert.equal(split.entityAt([2, 2])?.type, "dead-pumpkin");
    const rest = split.harvestAt([0, 0]);
    assert.deepEqual(rest.harvested && rest.gained, { pumpkin: 8 }, "the biggest square without the dead pumpkin is 2x2");
  });

  it("pumpkins that are still growing do not merge: harvesting them destroys only that tile", () => {
    const farm = soilFarm(2, { carrot: 1024 }, scripted(0, 0.999, 0.9));
    farm.plantAt([0, 0], "pumpkin");
    farm.plantAt([1, 0], "pumpkin");
    farm.advance(80);
    assert.equal(farm.canHarvestAt([0, 0]), true);
    assert.equal(farm.canHarvestAt([1, 0]), false);
    const result = farm.harvestAt([1, 0]);
    assert.deepEqual(result.harvested && result.gained, {});
    assert.equal(farm.canHarvestAt([0, 0]), true);
  });
});

describe("sunflowers", () => {
  /** Plants a sunflower on every tile of a 4x4 farm; the first ten get the given petals, the rest none. */
  function field(petals: number[]): FarmState {
    const draws = petals.flatMap(count => [0, petalsRoll(count)]);
    const farm = soilFarm(4, { carrot: 16 }, scripted(...draws));
    petals.forEach((_, index) => farm.plantAt(positions(4)[index], "sunflower"));
    farm.advance(secondsToTicks(5.6));
    return farm;
  }

  it("has 7-15 petals, measurable (also before it is grown)", () => {
    const farm = soilFarm(2, { carrot: 2 }, scripted(0, petalsRoll(7), 0.999, 0.999));
    farm.plantAt([0, 0], "sunflower");
    farm.plantAt([1, 0], "sunflower");
    assert.equal(farm.measureAt([0, 0]), 7);
    assert.equal(farm.measureAt([1, 0]), 15);
    assert.equal(farm.canHarvestAt([0, 0]), false);
  });

  it("pays power; with at least 10 flowers the one with the most petals pays 8x", () => {
    const farm = field([7, 8, 9, 10, 11, 12, 13, 14, 15, 15]);
    const biggest = farm.harvestAt([0, 2]); // index 8: 15 petals
    assert.deepEqual(biggest.harvested && biggest.gained, { power: 8 });
    assert.equal(farm.itemCount("power"), 8);
  });

  it("fewer than 10 flowers: no bonus, even for the biggest", () => {
    const farm = field([7, 8, 9, 10, 11, 12, 13, 14, 15]);
    const result = farm.harvestAt([0, 2]);
    assert.deepEqual(result.harvested && result.gained, { power: 1 });
  });

  it("harvesting a flower that is not the biggest pays normally and also costs the next bonus", () => {
    const farm = field([7, 8, 9, 10, 11, 12, 13, 14, 15, 15]);
    assert.deepEqual((farm.harvestAt([0, 0]) as { gained: unknown }).gained, { power: 1 }, "7 petals, 10 flowers on the farm");
    assert.deepEqual((farm.harvestAt([0, 2]) as { gained: unknown }).gained, { power: 1 }, "9 flowers left, no bonus");
  });

  it("a flower that is still growing is destroyed for nothing", () => {
    const farm = soilFarm(2, { carrot: 1 }, ZERO);
    farm.plantAt([0, 0], "sunflower");
    const result = farm.harvestAt([0, 0]);
    assert.equal(result.harvested && result.destroyed, true);
    assert.equal(farm.itemCount("power"), 0);
  });
});

describe("cactus", () => {
  /** sizes[y][x] with the top row last printed first, exactly like the grids on the wiki. */
  function cactusField(rows: number[][]): FarmState {
    const side = rows.length;
    const cells = positions(side).map(([x, y]) => ({ x, y, size: rows[side - 1 - y][x] }));
    const farm = soilFarm(side, { pumpkin: 64 * side * side }, scripted(...cells.map(cell => sizeRoll(cell.size))));
    for (const cell of cells) farm.plantAt([cell.x, cell.y], "cactus");
    farm.advance(400);
    return farm;
  }

  it("grows in exactly 1 s, has a size 0-9 and pays 1 for a lone harvest", () => {
    const farm = soilFarm(2, { pumpkin: 64 }, scripted(sizeRoll(4)));
    farm.plantAt([0, 0], "cactus");
    assert.equal(farm.measureAt([0, 0]), 4);
    farm.advance(399);
    assert.equal(farm.canHarvestAt([0, 0]), false);
    farm.advance(1);
    const result = farm.harvestAt([0, 0]);
    assert.deepEqual(result.harvested && result.gained, { cactus: 1 });
  });

  it("wiki example grids: a fully sorted field is harvested at once and pays n squared", () => {
    for (const rows of [[[3, 4, 5], [2, 3, 4], [1, 2, 3]], [[3, 3, 3], [2, 2, 2], [1, 1, 1]], [[1, 2, 3], [1, 2, 3], [1, 2, 3]], [[1, 5, 9], [1, 3, 8], [1, 3, 4]]]) {
      const farm = cactusField(rows);
      const result = farm.harvestAt([1, 1]);
      assert.deepEqual(result.harvested && result.gained, { cactus: 81 }, JSON.stringify(rows));
      assert.equal(result.harvested && result.cleared.length, 9);
    }
  });

  it("wiki example: only the lower-left cactus is sorted, which is not enough to spread", () => {
    const farm = cactusField([[1, 5, 3], [4, 9, 7], [3, 3, 2]]);
    const result = farm.harvestAt([0, 0]);
    assert.deepEqual(result.harvested && result.gained, { cactus: 1 });
    assert.notEqual(farm.entityAt([1, 1]), null);
  });

  it("an unsorted field harvests one cactus at a time; sorting it with swap() enables the chain", () => {
    const rows = [[2, 1], [1, 2]]; // top row 2 1, bottom row 1 2: the top row is out of order
    const unsorted = cactusField(rows);
    const lone = unsorted.harvestAt([0, 0]);
    assert.deepEqual(lone.harvested && lone.gained, { cactus: 1 });
    const sorted = cactusField(rows);
    assert.equal(sorted.swapAt([0, 1], [1, 1]), true); // rows become 1 2 / 1 2
    const chain = sorted.harvestAt([0, 0]);
    assert.deepEqual(chain.harvested && chain.gained, { cactus: 16 }, "4 cacti at once pay 4 squared");
  });

  it("a neighbour that is not fully grown blocks the chain", () => {
    const farm = soilFarm(2, { pumpkin: 128 }, scripted(sizeRoll(1), sizeRoll(2)));
    farm.plantAt([0, 0], "cactus");
    farm.advance(200);
    farm.plantAt([1, 0], "cactus"); // planted later, still growing
    farm.advance(200);
    const result = farm.harvestAt([0, 0]);
    assert.deepEqual(result.harvested && result.gained, { cactus: 1 });
  });

  it("swap exchanges two cacti and refuses everything else", () => {
    const farm = soilFarm(2, { pumpkin: 128 }, scripted(sizeRoll(1), sizeRoll(7)));
    farm.plantAt([0, 0], "cactus");
    farm.plantAt([1, 0], "cactus");
    assert.equal(farm.swapAt([0, 0], [1, 0]), true);
    assert.equal(farm.measureAt([0, 0]), 7);
    assert.equal(farm.measureAt([1, 0]), 1);
    assert.equal(farm.swapAt([0, 0], [0, 1]), true, "a cactus can move onto empty soil");
    assert.equal(farm.measureAt([0, 1]), 7);
    assert.equal(farm.entityAt([0, 0]), null);
    const grassy = new FarmState({ width: 2, height: 2 });
    assert.equal(grassy.swapAt([0, 0], [1, 0]), false, "grass cannot be swapped");
  });

  it("a cactus cannot be swapped onto grassland", () => {
    const farm = new FarmState({ width: 2, height: 2 }, { pumpkin: 64 }, { random: ZERO });
    farm.tillAt([0, 0]);
    farm.plantAt([0, 0], "cactus");
    farm.harvestAt([1, 0]);
    farm.tillAt([1, 0]);
    farm.tillAt([1, 0]); // back to grassland, now covered with fresh grass
    assert.equal(farm.swapAt([0, 0], [1, 0]), false);
  });
});

describe("measure", () => {
  it("returns None for entities without a measurable value", () => {
    const farm = new FarmState({ width: 2, height: 2 });
    assert.equal(farm.measureAt([0, 0]), null);
    farm.tillAt([0, 0]);
    assert.equal(farm.measureAt([0, 0]), null);
  });
});
