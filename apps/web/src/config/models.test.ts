import assert from "node:assert/strict";
import test from "node:test";
import { pumpkinPiece, resolveCropModel, type ModelKey } from "./models.ts";

const has = (...keys: ModelKey[]) => (key: ModelKey) => keys.includes(key);
const single = { localX: 0, localY: 0, side: 1 };

test("pumpkin tiling picks and rotates pieces", () => {
  assert.equal(pumpkinPiece(single).key, "pumpkin-single");
  assert.deepEqual([[0, 0], [2, 0], [2, 2], [0, 2]].map(([localX, localY]) => pumpkinPiece({ localX, localY, side: 3 }).rotationZ / (Math.PI / 2)), [0, 1, 2, 3]);
  assert.deepEqual([[1, 0], [2, 1], [1, 2], [0, 1]].map(([localX, localY]) => pumpkinPiece({ localX, localY, side: 3 }).rotationZ / (Math.PI / 2)), [0, 1, 2, 3]);
  assert.equal(pumpkinPiece({ localX: 1, localY: 1, side: 3 }).key, "pumpkin-center");
});

test("cactus uses a size model, then a scaled generic one, then the placeholder", () => {
  const cactus = { type: "cactus", size: 9 };
  assert.equal(resolveCropModel(cactus, single, has("cactus", "cactus-size-9"))![0].key, "cactus-size-9");
  assert.equal(resolveCropModel(cactus, single, has("cactus"))![0].scale, 1);
  assert.equal(resolveCropModel(cactus, single, has()), null);
});

test("an incomplete merged pumpkin set keeps the placeholder", () => {
  assert.equal(resolveCropModel({ type: "pumpkin" }, { localX: 0, localY: 0, side: 3 }, has("pumpkin-corner")), null);
  assert.ok(resolveCropModel({ type: "pumpkin" }, { localX: 0, localY: 0, side: 2 }, has("pumpkin-corner")));
});
