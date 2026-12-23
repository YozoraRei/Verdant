import assert from "node:assert/strict";
import test from "node:test";
import { blockAtLine, duplicateAt, editAt, indentBlock, moveBlock, outdentBlock, parseBlocks, serializeBlocks, type Block } from "./blocks.ts";
const tree: Block[] = [
  { kind: "for", name: "", args: "i in range(3)", children: [{ kind: "call", name: "move", args: "North", children: [] }] },
  { kind: "while", name: "", args: "False", children: [] },
  { kind: "call", name: "harvest", args: "", children: [] },
];
test("blocks round-trip and produce indented Python", () => {
  const code = serializeBlocks(tree);
  assert.deepEqual(parseBlocks(code), tree);
  assert.equal(code.split("\n").slice(1).join("\n"), "for i in range(3):\n    move(North)\nwhile False:\n    pass\nharvest()");
  assert.equal(blockAtLine(tree, 2)?.name, "move");
  assert.equal(blockAtLine(tree, 5)?.name, "harvest");
});
test("ordinary scripts stay in script mode", () => {
  assert.equal(parseBlocks("move(North)"), null);
  assert.equal(parseBlocks("# verdant-blocks:oops"), null);
});
test("tree operations support reorder, nesting, outdent and duplication", () => {
  const indented = indentBlock(tree, [2]);
  assert.equal(indented[1].children[0].name, "harvest");
  const outdented = outdentBlock(indented, [1, 0]);
  assert.equal(outdented[2].name, "harvest");
  const moved = moveBlock(tree, [2], [0], 1);
  assert.equal(moved[0].children[1].name, "harvest");
  const movedIntoLaterContainer = moveBlock(tree, [0], [1], 0);
  assert.equal(movedIntoLaterContainer[0].kind, "while");
  assert.equal(movedIntoLaterContainer[0].children[0].kind, "for");
  const duplicated = duplicateAt(tree, [0]);
  assert.equal(duplicated.length, 4);
  assert.notEqual(duplicated[1], tree[0]);
  assert.equal(editAt(tree, [0, 0], block => [{ ...block, args: "East" }])[0].children[0].args, "East");
});
test("else and function blocks serialize as Python containers", () => {
  const extended: Block[] = [
    { kind: "if", name: "", args: "ready()", children: [{ kind: "call", name: "move", args: "North", children: [] }] },
    { kind: "else", name: "", args: "", children: [{ kind: "function", name: "", args: "work()", children: [{ kind: "code", name: "", args: "return 1", children: [] }] }] },
  ];
  const code = serializeBlocks(extended);
  assert.match(code, /if ready\(\):\n    move\(North\)\nelse:\n    def work\(\):\n        return 1/);
  assert.deepEqual(parseBlocks(code), extended);
});
