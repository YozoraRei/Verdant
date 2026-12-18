import assert from "node:assert/strict";
import testCase from "node:test";
import { FarmState } from "./farm-state.ts";

const bounds = { width: 16, height: 16 };

testCase("public game time is derived from world ticks", () => {
  const farm = new FarmState(bounds);
  farm.advance(19);
  assert.equal(farm.seconds, 0.95);
  assert.equal(farm.getSnapshot().seconds, 0.95);
  farm.advance(1);
  assert.equal(farm.seconds, 1);
  assert.equal(farm.getSnapshot().seconds, 1);
});














testCase("maze is connected, blocks walls, exposes treasure and awards Gold", () => {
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
  const hedgeCell = maze!.cells.find(cell => cell.position[0] !== maze!.treasure[0] || cell.position[1] !== maze!.treasure[1])!;
  assert.equal(farm.entityAt(hedgeCell.position)?.type, "hedge");
  const directions = ["up", "right", "down", "left"] as const;
  for (const cell of maze!.cells) {
    for (const direction of cell.open) assert.equal(farm.canMoveAt(cell.position, direction), true);
    for (const direction of directions) if (!cell.open.includes(direction)) assert.equal(farm.canMoveAt(cell.position, direction), false);
  }
  const result = farm.harvestAt(maze!.treasure);
  assert.equal(result.harvested, true);
  assert.equal(farm.itemCount("gold"), 16);
  assert.equal(farm.getSnapshot().maze, null);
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

















testCase("realtime ticks throttle immutable React snapshots while preserving live render state", () => {
  const farm=new FarmState(bounds);
  let notifications=0;
  farm.subscribe(()=>{notifications++;});
  const live=farm.getRenderState();
  farm.advanceRealtimeTick();farm.advanceRealtimeTick();farm.advanceRealtimeTick();
  assert.equal(notifications,0);
  farm.advanceRealtimeTick();
  assert.equal(notifications,1);
  farm.setRenderInterpolationAlpha(0.5);
  assert.equal(farm.getRenderState(),live);
  assert.equal(live.alpha,0.5);
  assert.equal(farm.getSnapshot().tick,4);
});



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


testCase("Carrot and Pumpkin remain Soil-only", () => {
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

testCase("maze coverage resets covered crops to grassland", () => {
  const farm = new FarmState(bounds, { "weird-substance": 2 });
  assert.equal(farm.plantAt([1,1], "bush").planted, true);
  assert.equal(farm.useItemAt([1,1], "weird-substance", 2), true);
  const maze = farm.getSnapshot().maze!;
  assert.equal(maze.cells.length, 4);
  for (const cell of maze.cells) {
    assert.equal(farm.groundAt(cell.position), "grassland");
    assert.ok(["hedge","treasure"].includes(String(farm.entityAt(cell.position)?.type)));
  }
});
