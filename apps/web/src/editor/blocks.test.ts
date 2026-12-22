import assert from "node:assert/strict";
import test from "node:test";
import { blockAtLine, duplicateAt, editAt, indentBlock, moveBlock, outdentBlock, parseBlocks, parsePythonBlocks, serializeBlocks, type Block } from "./blocks.ts";
const tree: Block[] = [
  { kind: "for", name: "", args: "i in range(3)", children: [{ kind: "call", name: "move", args: "North", children: [] }] },
  { kind: "while", name: "", args: "False", children: [] },
  { kind: "call", name: "harvest", args: "", children: [] },
];
test("blocks round-trip and produce real Python newlines", () => {
  const code = serializeBlocks(tree);
  assert.ok(code.includes("\nfor i in range(3):\n"));
  assert.ok(!code.includes("\\nfor"));
  assert.deepEqual(parseBlocks(code), tree);
  assert.equal(code.split("\n").slice(1).join("\n"), "for i in range(3):\n    move(North)\nwhile False:\n    pass\nharvest()");
  assert.equal(blockAtLine(tree, 3)?.name, "move");
  assert.equal(blockAtLine(tree, 6)?.name, "harvest");
});
test("ordinary scripts stay in script mode until explicitly converted", () => {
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
test("else-if and else are validated as one ordered conditional chain", () => {
  const chain: Block[] = [
    { kind: "if", name: "", args: "ready()", children: [{ kind: "call", name: "move", args: "North", children: [] }] },
    { kind: "else-if", name: "", args: "has_seed()", children: [{ kind: "call", name: "plant", args: "Entities.Carrot", children: [] }] },
    { kind: "else", name: "", args: "", children: [{ kind: "call", name: "harvest", args: "", children: [] }] },
  ];
  const code = serializeBlocks(chain);
  assert.match(code, /if ready\(\):\n    move\(North\)\nelif has_seed\(\):\n    plant\(Entities.Carrot\)\nelse:\n    harvest\(\)/);
  assert.deepEqual(parseBlocks(code), chain);
  assert.throws(() => serializeBlocks([{ kind: "else", name: "", args: "", children: [] }]), /else must follow/);
});
test("multiline Python statements remain intact inside a raw-code block", () => {
  const raw: Block[] = [{ kind: "code", name: "", args: "total = 0\nfor value in [1, 2, 3]:\n    total += value\nprint(total)", children: [] }];
  const code = serializeBlocks(raw);
  assert.ok(code.endsWith("total = 0\nfor value in [1, 2, 3]:\n    total += value\nprint(total)"));
  assert.deepEqual(parseBlocks(code), raw);
});
test("Python source can be converted into editable structured blocks without losing statements", () => {
  const parsed = parsePythonBlocks("total = 0\nfor i in range(3):\n    total += i\nif total > 0:\n    print(total)\nelse:\n    print('empty')");
  assert.ok(parsed);
  const generated = serializeBlocks(parsed!);
  assert.match(generated, /total = 0\nfor i in range\(3\):\n    total \+= i\nif total > 0:/);
  assert.match(generated, /else:\n    print\('empty'\)/);
});
test("unsupported Python syntax falls back to one lossless raw block", () => {
  const source = "try:\n    risky()\nexcept Exception as error:\n    print(error)";
  const parsed = parsePythonBlocks(source);
  assert.equal(parsed?.length, 1);
  assert.equal(parsed?.[0].kind, "code");
  assert.equal(parsed?.[0].args, source);
});

test("multiline expressions inside a block fall back without changing indentation", () => {
  const source = "if ready():\n    configure(\n        first,\n        second,\n    )";
  const parsed = parsePythonBlocks(source);
  assert.equal(parsed?.length, 1);
  assert.equal(parsed?.[0].kind, "code");
  assert.equal(parsed?.[0].args, source);
});
