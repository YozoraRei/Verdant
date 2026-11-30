import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { PYTHON_BUILTINS, PYTHON_KEYWORDS } from "./python-vocabulary.ts";

const hasPython = spawnSync("python3", ["--version"]).status === 0;
const REMOVED_BY_RUNTIME = ["__import__", "eval", "exec", "compile", "open", "input"];

describe("python vocabulary matches what the runtime really supports", { skip: hasPython ? false : "python3 is not installed" }, () => {
  it("every suggested built-in exists in Python and is not removed by the Verdant namespace", () => {
    const script = `import builtins, json, keyword, sys\nnames = json.loads(sys.argv[1])\nprint(json.dumps({"missing": [n for n in names if not hasattr(builtins, n)], "keywords": [k for k in json.loads(sys.argv[2]) if k not in keyword.kwlist]}))`;
    const out = spawnSync("python3", ["-c", script, JSON.stringify(PYTHON_BUILTINS.map(b => b.name)), JSON.stringify(PYTHON_KEYWORDS)], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(out.stdout), { missing: [], keywords: [] });
    for (const removed of REMOVED_BY_RUNTIME) assert.ok(!PYTHON_BUILTINS.some(b => b.name === removed), removed);
  });

  it("has no import keywords and no duplicates", () => {
    assert.ok(!PYTHON_KEYWORDS.includes("import") && !PYTHON_KEYWORDS.includes("from"));
    assert.equal(new Set(PYTHON_KEYWORDS).size, PYTHON_KEYWORDS.length);
    assert.equal(new Set(PYTHON_BUILTINS.map(b => b.name)).size, PYTHON_BUILTINS.length);
  });
});
