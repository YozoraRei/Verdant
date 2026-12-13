import assert from "node:assert/strict";
import test from "node:test";
import { PYTHON_BUILTINS, PYTHON_KEYWORDS } from "./python-vocabulary.ts";

test("Python autocomplete vocabulary contains unique names", () => {
  const builtins = PYTHON_BUILTINS.map(entry => entry.name);
  assert.equal(new Set(builtins).size, builtins.length);
  assert.equal(new Set(PYTHON_KEYWORDS).size, PYTHON_KEYWORDS.length);
});

test("autocomplete never suggests removed or unsafe Python builtins", () => {
  const names = new Set(PYTHON_BUILTINS.map(entry => entry.name));
  for (const name of ["eval", "exec", "open", "input", "compile", "__import__", "globals", "locals"]) {
    assert.equal(names.has(name), false, `${name} must not be suggested`);
  }
});

test("workspace-only import syntax remains discoverable", () => {
  assert.ok(PYTHON_KEYWORDS.includes("import"));
  assert.ok(PYTHON_KEYWORDS.includes("from"));
  assert.ok(PYTHON_KEYWORDS.includes("as"));
});
