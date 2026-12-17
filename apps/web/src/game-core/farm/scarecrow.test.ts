import assert from "node:assert/strict";
import testCase from "node:test";
import { FarmState } from "./farm-state.ts";
import { canSolveWith, isNQueensSolved, yieldMultiplier } from "./scarecrow.ts";

testCase("influence follows queen lines and fades with distance", () => {
  assert.equal(yieldMultiplier([[0, 0]], [0, 0]), 2);
  assert.equal(yieldMultiplier([[0, 0]], [1, 1]), 1.5);
  assert.equal(yieldMultiplier([[0, 0]], [3, 0]), 1.25);
  assert.equal(yieldMultiplier([[0, 0]], [2, 1]), 1);
});

testCase("first scarecrow is random, later ones use the drone tile", () => {
  const farm = new FarmState({ width: 4, height: 4 });
  assert.equal(farm.placeScarecrow([0, 0]), true);
  const [first] = farm.scarecrows;
  assert.ok(canSolveWith(4, first!));
  const next = first![0] === 0 && first![1] === 0 ? [1, 1] as const : [0, 0] as const;
  assert.equal(farm.placeScarecrow(next), true);
  assert.deepEqual(farm.scarecrows[1], next);
  assert.equal(farm.placeScarecrow(next), false);
  farm.clear();
  assert.equal(farm.scarecrows.length, 0);
});

testCase("N-Queens completion and solvability", () => {
  assert.equal(isNQueensSolved([[1, 0], [3, 1], [0, 2], [2, 3]], 4), true);
  assert.equal(isNQueensSolved([[0, 0], [1, 1], [2, 2], [3, 3]], 4), false);
  for (let n = 7; n <= 10; n += 1) for (let i = 0; i < n * n; i += 1) assert.ok(canSolveWith(n, [i % n, Math.floor(i / n)]));
});

testCase("solving N-Queens harvests mature crops and removes scarecrows", () => {
  const farm = new FarmState({ width: 4, height: 4 }, {}, { random: () => 0 });
  // The deterministic first tile is [1, 0], which belongs to this valid 4-Queens solution.
  assert.equal(farm.placeScarecrow([0, 0]), true);
  assert.equal(farm.plantAt([3, 3], "bush").planted, true);
  farm.advanceTicks(100);
  assert.equal(farm.canHarvestAt([3, 3]), true);

  for (const tile of [[3, 1], [0, 2], [2, 3]] as const) {
    assert.equal(farm.placeScarecrow(tile), true);
  }

  assert.equal(farm.nQueensSolved, true);
  assert.equal(farm.scarecrows.length, 0);
  assert.equal(farm.canHarvestAt([3, 3]), false);
  assert.ok(farm.itemCount("wood") > 0);
});
