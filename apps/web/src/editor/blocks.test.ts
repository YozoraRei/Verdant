import assert from "node:assert/strict";
import test from "node:test";
import { blockAtLine, editAt, parseBlocks, serializeBlocks, type Block } from "./blocks.ts";

const tree: Block[] = [{ kind: "for", name: "", args: "i in range(3)", children: [{ kind: "call", name: "move", args: "North", children: [] }] },
  { kind: "while", name: "", args: "False", children: [] }, { kind: "call", name: "harvest", args: "", children: [] }];

test("blocks round-trip and produce indented Python", () => {
  const code = serializeBlocks(tree);
  assert.deepEqual(parseBlocks(code), tree);
  assert.equal(code.split("\n").slice(1).join("\n"), "for i in range(3):\n    move(North)\nwhile False:\n    pass\nharvest()");
  assert.equal(blockAtLine(tree, 3)?.name, "move");
  assert.equal(blockAtLine(tree, 6)?.name, "harvest");
});

test("ordinary scripts stay in script mode", () => {
  assert.equal(parseBlocks("move(North)"), null);
  assert.equal(parseBlocks("# verdant-blocks:oops"), null);
});

test("edits address blocks by position", () => {
  assert.equal(editAt(tree, [0, 0], block => [{ ...block, args: "East" }])[0].children[0].args, "East");
  assert.equal(editAt(tree, [0, 0], () => [])[0].children.length, 0);
  assert.equal(editAt(tree, [], null, 2)[1].name, "harvest");
});
