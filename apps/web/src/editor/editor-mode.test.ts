import assert from "node:assert/strict";
import test from "node:test";
import { blockAtLine, generatePython, parseBlocks, serializeBlocks, type Block } from "./blocks.ts";
import { activeSource, emptyWorkspace, pythonToBlocks, replaceFromOther, switchMode, upgradeLegacy, type ModeContent } from "./editor-mode.ts";

const call = (name: string, args = ""): Block => ({ kind: "call", name, args, children: [] });
const loop = (...children: Block[]): Block => ({ kind: "for", name: "", args: "i in range(3)", children });
const withBlocks = (...blocks: Block[]): ModeContent => ({ code: "", mode: "blocks", workspace: { ...emptyWorkspace(), blocks } });
const go = (file: ModeContent, mode: "script" | "blocks") => switchMode(file, mode).patch;

test("letters r and n survive and lines are real lines", () => {
  const code = generatePython([loop(call("move", "North"), call("harvest"))]);
  assert.equal(code, "for i in range(3):\n    move(North)\n    harvest()");
});
test("old saved text is recovered, including a backslash-n inside an argument", () => {
  const blocks = [call("print", '"a\\nb"'), loop()];
  const old = `# verdant-blocks:${JSON.stringify(blocks)}\\n p i t()`;
  assert.deepEqual(parseBlocks(old), blocks);
  assert.deepEqual(parseBlocks(serializeBlocks(blocks)), blocks);
  const upgraded = upgradeLegacy<ModeContent>({ code: old });
  assert.equal(upgraded.mode, "blocks");
  assert.equal(activeSource(upgraded), 'print("a\\nb")\nfor i in range(3):\n    pass');
});
test("Block → Script → Block keeps the blocks", () => {
  const file = withBlocks(loop(loop(call("harvest"))));
  const back = go(go(file, "script"), "blocks");
  assert.deepEqual(back.workspace?.blocks, file.workspace?.blocks);
  assert.equal(go(file, "script").code, generatePython(file.workspace!.blocks));
});
test("Script → Block → Script keeps the original text exactly", () => {
  const code = "# farm\nfor i in range(3):\n\n    harvest()  # ripe\n";
  const back = go(go({ code, mode: "script" }, "blocks"), "script");
  assert.equal(back.code, code);
});
test("unsupported syntax stays in Script mode with nothing lost", () => {
  for (const code of ["try:\n    harvest()\nexcept Exception:\n    pass", "x = [1,\n 2]", 'x = """\nhi"""', "class A:\n    pass", "if x: harvest()"]) {
    const result = switchMode({ code, mode: "script" }, "blocks");
    assert.equal(result.patch.code, code);
    assert.equal(result.patch.mode, "script");
    assert.ok(result.notice);
  }
});
test("when both sides were edited neither is overwritten until Replace", () => {
  // Diverge: an unsupported script keeps the earlier blocks on screen, which the player then edits.
  let file = go(go({ code: "harvest()", mode: "script" }, "blocks"), "script");
  file = go({ ...file, code: "class A:\n    pass" }, "blocks");
  file = { ...file, workspace: { ...file.workspace!, blocks: [call("till")] } };
  const both = switchMode(file, "script");
  assert.equal(both.patch.code, "class A:\n    pass");
  assert.deepEqual(both.patch.workspace?.blocks, [call("till")]);
  assert.ok(both.notice);
  assert.equal(replaceFromOther(both.patch).patch.code, "till()");
});

test("rapid switching without edits is stable", () => {
  let file: ModeContent = { code: "a = f() + g()\n", mode: "script" };
  for (let i = 0; i < 40; i++) file = go(file, i % 2 ? "script" : "blocks");
  assert.equal(file.code, "a = f() + g()\n");
});
test("generated Python converts back to the same tree; comment-only bodies get pass", () => {
  const blocks: Block[] = [{ kind: "function", name: "", args: "run()", children: [loop({ kind: "code", name: "", args: "# later", children: [] })] }];
  const python = generatePython(blocks);
  assert.match(python, /# later\n {8}pass$/);
  assert.ok("blocks" in pythonToBlocks(python));
  assert.equal(blockAtLine(blocks, 4)?.kind, "for");
});
