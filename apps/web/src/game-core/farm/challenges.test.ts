import assert from "node:assert/strict";
import testCase from "node:test";
import { completeChallenges } from "./challenges.ts";

testCase("challenges unlock in order, N-Queens is independent", () => {
  const done = new Set<string>();
  completeChallenges(done, { harvested: { wood: 500 }, best: {}, nQueensSolved: true });
  assert.deepEqual([...done], ["n-queens"]);
  completeChallenges(done, { harvested: { wood: 500, hay: 50 }, best: {}, nQueensSolved: false });
  assert.deepEqual([...done], ["n-queens", "hay", "wood"]);
});
