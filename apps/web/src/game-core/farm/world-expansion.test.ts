import assert from "node:assert/strict";
import testCase from "node:test";
import { FarmState } from "./farm-state.ts";
import { createDefaultRegistry } from "../api/definitions.ts";

const bounds = { width: 8, height: 8 };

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

testCase("Wheat and Rice enforce their terrain and share crop growth/harvest lifecycle", () => {
  const farm = new FarmState(bounds);
  farm.tillAt([0, 0]);
  assert.equal(farm.plantAt([0, 0], "rice").planted, false);
  assert.deepEqual(farm.plantAt([0, 0], "wheat"), { planted: true });
  farm.advance(100);
  assert.equal(farm.entityAt([0, 0])?.mature, true);
  const wheat = farm.harvestAt([0, 0]);
  assert.equal(wheat.harvested, true);
  if (wheat.harvested) assert.equal(wheat.gained.wheat, 1);

  farm.puddleAt([0, 0]);
  assert.equal(farm.plantAt([0, 0], "wheat").planted, false);
  assert.deepEqual(farm.plantAt([0, 0], "rice"), { planted: true });
  farm.advance(120);
  const rice = farm.harvestAt([0, 0]);
  assert.equal(rice.harvested, true);
  if (rice.harvested) assert.equal(rice.gained.rice, 1);
});

testCase("Barn and Henhouse merge only with their own type and enforce animal compatibility", () => {
  const farm = new FarmState(bounds);
  assert.equal(farm.buildAt([0, 0], "barn"), true);
  assert.equal(farm.buildAt([1, 0], "barn"), true);
  assert.equal(farm.buildAt([2, 0], "henhouse"), true);
  const snapshot = farm.getSnapshot();
  assert.equal(snapshot.buildings.find(b => b.position[0] === 0)?.size, 2);
  assert.equal(snapshot.buildings.find(b => b.position[0] === 2)?.size, 1);
  assert.equal(farm.addAnimalAt([0, 0], "cow"), true);
  assert.equal(farm.addAnimalAt([0, 0], "sheep"), true);
  assert.equal(farm.addAnimalAt([0, 0], "pig"), true);
  assert.equal(farm.addAnimalAt([0, 0], "chicken"), false);
  assert.equal(farm.addAnimalAt([2, 0], "duck"), true);
  assert.equal(farm.addAnimalAt([2, 0], "cow"), false);
  assert.equal(farm.getSnapshot().buildings.find(b => b.position[0] === 0)?.capacity, 4);
});

testCase("feeding consumes the correct crop and production excludes Pig", () => {
  const farm = new FarmState(bounds, { wheat: 2, carrot: 1, rice: 1 });
  farm.buildAt([0, 0], "barn");
  farm.buildAt([1, 0], "barn");
  farm.buildAt([2, 0], "henhouse");
  farm.addAnimalAt([0, 0], "cow");
  farm.addAnimalAt([0, 0], "sheep");
  farm.addAnimalAt([0, 0], "pig");
  farm.addAnimalAt([2, 0], "chicken");
  assert.equal(farm.feedAt([0, 0]), true);
  assert.equal(farm.feedAt([0, 0]), true);
  assert.equal(farm.feedAt([0, 0]), true);
  assert.equal(farm.feedAt([2, 0]), true);
  assert.equal(farm.itemCount("wheat"), 0);
  assert.equal(farm.itemCount("carrot"), 0);
  assert.equal(farm.itemCount("rice"), 0);
  farm.advance(600);
  assert.equal(farm.itemCount("milk"), 1);
  assert.equal(farm.itemCount("wool"), 1);
  assert.equal(farm.itemCount("eggs"), 1);
  assert.equal(farm.itemCount("pork"), 0);
  assert.equal(farm.slaughterAt([0, 0], "pig"), true);
  assert.equal(farm.itemCount("pork"), 1);
});

testCase("breeding requires a compatible pair, wood cost, cooldown and free capacity", () => {
  const farm = new FarmState(bounds, { wood: 2 });
  farm.buildAt([0, 0], "barn");
  farm.buildAt([1, 0], "barn");
  farm.addAnimalAt([0, 0], "cow");
  farm.addAnimalAt([1, 0], "cow");
  assert.equal(farm.breedAt([0, 0]), true);
  assert.equal(farm.itemCount("wood"), 1);
  assert.equal(farm.getSnapshot().animals.length, 3);
  assert.equal(farm.breedAt([0, 0]), false);
  farm.advance(2400);
  assert.equal(farm.breedAt([1, 0]), true);
  assert.equal(farm.getSnapshot().animals.length, 4);
  assert.equal(farm.addAnimalAt([1, 0], "cow"), false);
});

testCase("maze is a connected perfect maze, blocks walls, exposes treasure and awards Gold", () => {
  const farm = new FarmState(bounds, { "weird-substance": 4 });
  farm.tillAt([1, 1]);
  assert.equal(farm.plantAt([1, 1], "bush").planted, true);
  assert.equal(farm.useItemAt([1, 1], "weird-substance", 4), true);
  assert.equal(farm.itemCount("weird-substance"), 0);
  const maze = farm.getSnapshot().maze;
  assert.ok(maze);
  assert.equal(maze?.size, 4);
  assert.deepEqual(farm.measureTreasureAt([1, 1]), maze!.treasure);
  assert.equal(farm.entityAt(maze!.treasure)?.type, "treasure");
  const hedgeCell=maze!.cells.find(cell=>cell.position[0]!==maze!.treasure[0]||cell.position[1]!==maze!.treasure[1])!;
  assert.equal(farm.entityAt(hedgeCell.position)?.type, "hedge");
  const directions = ["up", "right", "down", "left"] as const;
  const delta = { up: [0, 1], right: [1, 0], down: [0, -1], left: [-1, 0] } as const;
  for (const cell of maze!.cells) {
    for (const direction of cell.open) assert.equal(farm.canMoveAt(cell.position, direction), true);
    for (const direction of directions) {
      if (!cell.open.includes(direction)) assert.equal(farm.canMoveAt(cell.position, direction), false);
    }
  }
  const start = maze!.origin;
  const key = (p: readonly number[]) => p[0] + "," + p[1];
  const queue: Array<{ position: readonly [number, number]; path: Array<typeof directions[number]> }> = [{ position: start, path: [] }];
  const seen = new Set([key(start)]);
  let route: Array<typeof directions[number]> | null = null;
  for (let i = 0; i < queue.length && route === null; i++) {
    const current = queue[i];
    if (key(current.position) === key(maze!.treasure)) { route = current.path; break; }
    for (const direction of directions) {
      if (!farm.canMoveAt(current.position, direction)) continue;
      const d = delta[direction], next: readonly [number, number] = [current.position[0] + d[0], current.position[1] + d[1]];
      if (seen.has(key(next))) continue;
      seen.add(key(next)); queue.push({ position: next, path: [...current.path, direction] });
    }
  }
  assert.ok(route);
  let position: readonly [number, number] = start;
  for (const direction of route!) {
    assert.equal(farm.canMoveAt(position, direction), true);
    const d = delta[direction]; position = [position[0] + d[0], position[1] + d[1]];
  }
  assert.deepEqual(position, maze!.treasure);
  const result = farm.harvestAt(position);
  assert.equal(result.harvested, true);
  assert.equal(farm.itemCount("gold"), 16);
  assert.equal(farm.getSnapshot().maze, null);
});

testCase("registry exposes the expansion commands and constants", () => {
  const registry = createDefaultRegistry();
  for (const name of ["puddle", "breed", "feed", "slaughter", "add_animal"]) assert.ok(registry.get(name));
  const manifest = registry.pythonManifest();
  assert.ok(manifest.constants.wheat);
  assert.ok(manifest.constants.rice);
  assert.ok(manifest.constants.cow);
  assert.ok(manifest.constants.henhouse);
});
testCase("harvesting a hedge destroys the maze without a Gold payout", () => {
  const farm = new FarmState(bounds, { "weird-substance": 4 });
  farm.tillAt([1, 1]);
  farm.plantAt([1, 1], "bush");
  farm.useItemAt([1, 1], "weird-substance", 4);
  const maze = farm.getSnapshot().maze!;
  const wrong = maze.cells.find(cell => cell.position[0] !== maze.treasure[0] || cell.position[1] !== maze.treasure[1])!.position;
  const result = farm.harvestAt(wrong);
  assert.equal(result.harvested, true);
  if (result.harvested) assert.equal(result.destroyed, true);
  assert.equal(farm.itemCount("gold"), 0);
  assert.equal(farm.getSnapshot().maze, null);
});

testCase("using Weird Substance on Treasure pays the area and relocates it", () => {
  const farm = new FarmState(bounds, { "weird-substance": 8 });
  farm.tillAt([1, 1]);
  farm.plantAt([1, 1], "bush");
  farm.useItemAt([1, 1], "weird-substance", 4);
  const first = farm.getSnapshot().maze!;
  assert.equal(farm.useItemAt(first.treasure, "weird-substance", 4), true);
  const second = farm.getSnapshot().maze!;
  assert.notDeepEqual(second.treasure, first.treasure);
  assert.equal(farm.itemCount("gold"), 16);
  assert.equal(farm.itemCount("weird-substance"), 0);
});

testCase("maze treasure reuse is capped at 300 relocations", () => {
  const farm = new FarmState(bounds, { "weird-substance": 1208 });
  farm.tillAt([1, 1]);
  farm.plantAt([1, 1], "bush");
  farm.useItemAt([1, 1], "weird-substance", 4);
  for (let i = 0; i < 300; i++) {
    const treasure = farm.getSnapshot().maze!.treasure;
    assert.equal(farm.useItemAt(treasure, "weird-substance", 4), true);
  }
  const finalTreasure = farm.getSnapshot().maze!.treasure;
  assert.equal(farm.useItemAt(finalTreasure, "weird-substance", 4), false);
  assert.equal(farm.itemCount("weird-substance"), 4);
  assert.equal(farm.itemCount("gold"), 300 * 16);
});

testCase("existing Carrot and Pumpkin crops remain Soil-only", () => {
  const farm = new FarmState(bounds, { hay: 512, wood: 512, carrot: 512 });
  farm.tillAt([0, 0]);
  assert.equal(farm.plantAt([0, 0], "carrot").planted, true);
  farm.tillAt([1, 0]);
  farm.puddleAt([1, 0]);
  assert.equal(farm.plantAt([1, 0], "carrot").planted, false);
  assert.equal(farm.plantAt([1, 0], "pumpkin").planted, false);
  farm.tillAt([2, 0]);
  assert.equal(farm.plantAt([2, 0], "pumpkin").planted, true);
});

testCase("feeding refuses an animal when its required food is unavailable", () => {
  const farm = new FarmState(bounds, { rice: 1 });
  farm.buildAt([0, 0], "barn");
  farm.addAnimalAt([0, 0], "cow");
  assert.equal(farm.feedAt([0, 0]), false);
  assert.equal(farm.itemCount("rice"), 1);
});

testCase("breeding rejects a single animal, mixed species and missing breeding cost", () => {
  const single = new FarmState(bounds, { wood: 1 });
  single.buildAt([0, 0], "barn");
  single.addAnimalAt([0, 0], "cow");
  assert.equal(single.breedAt([0, 0]), false);

  const mixed = new FarmState(bounds, { wood: 1 });
  mixed.buildAt([0, 0], "barn");
  mixed.addAnimalAt([0, 0], "cow");
  mixed.addAnimalAt([0, 0], "sheep");
  assert.equal(mixed.breedAt([0, 0]), false);

  const noCost = new FarmState(bounds);
  noCost.buildAt([0, 0], "barn");
  noCost.addAnimalAt([0, 0], "cow");
  noCost.addAnimalAt([0, 0], "cow");
  assert.equal(noCost.breedAt([0, 0]), false);
});

testCase("slaughter produces the correct meat for every animal type", () => {
  const cases = [
    ["cow", "barn", "beef"], ["sheep", "barn", "mutton"], ["pig", "barn", "pork"],
    ["chicken", "henhouse", "chicken-meat"], ["duck", "henhouse", "duck-meat"],
  ] as const;
  for (const [animal, building, meat] of cases) {
    const farm = new FarmState(bounds);
    farm.buildAt([0, 0], building);
    farm.addAnimalAt([0, 0], animal);
    assert.equal(farm.slaughterAt([0, 0], animal), true);
    assert.equal(farm.itemCount(meat), 1);
  }
});

testCase("product storage capacity prevents production overflow", () => {
  const farm = new FarmState(bounds, { wheat: 1, milk: 10 });
  farm.buildAt([0, 0], "barn");
  farm.addAnimalAt([0, 0], "cow");
  farm.feedAt([0, 0]);
  farm.advance(600);
  assert.equal(farm.itemCount("milk"), 10);
});
