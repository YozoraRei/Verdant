import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { createDefaultRegistry } from "../api/definitions.ts";
import { PYTHON_RUNTIME_SOURCE, formatPythonError } from "./python-bootstrap.ts";

/**
 * These tests execute the *real* bootstrap source with CPython, using the same restricted
 * namespace as the worker. Pyodide itself is not involved (it needs the network), so they
 * cover the Python-side contract only: syntax, imports, argument forwarding, error mapping.
 */
const python = spawnSync("python3", ["--version"]);
const hasPython = python.status === 0;

const DRIVER = `
import io, json, sys, contextlib
payload = json.load(sys.stdin)
g = {"__name__": "pyodide_globals"}
exec(payload["runtime"], g)
calls = []
replies = payload["replies"]

def rpc(name, *args):
    calls.append([name, list(args)])
    return json.dumps(replies.get(name, {"ok": True, "value": None}))

out = io.StringIO()
result = {"error": None}
try:
    g["_verdant_validate"](payload["source"])
    ns = g["_verdant_new_namespace"]()
    g["_verdant_populate"](ns, json.dumps(payload["manifest"]), rpc)
    with contextlib.redirect_stdout(out):
        exec(compile(payload["source"], "main.py", "exec"), ns)
except BaseException as e:
    result["error"] = type(e).__name__ + ": " + str(e)
result["calls"] = calls
result["stdout"] = out.getvalue()
print(json.dumps(result))
`;

type Replies = Record<string, unknown>;
function runPython(source: string, replies: Replies = {}) {
  const input = JSON.stringify({ runtime: PYTHON_RUNTIME_SOURCE, manifest: createDefaultRegistry().pythonManifest(), source, replies });
  const result = spawnSync("python3", ["-c", DRIVER], { input, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as { error: string | null; calls: Array<[string, unknown[]]>; stdout: string };
}

describe("Python bootstrap", { skip: hasPython ? false : "python3 is not installed" }, () => {
  it("runs ordinary Python: variables, for, if, while, def, list, dict, print", () => {
    const result = runPython(`
total = 0
for i in range(4):
    if i % 2 == 0:
        total += i
def double(x):
    return x * 2
items = [double(n) for n in range(3)]
table = {"a": 1}
n = 0
while n < 3:
    n += 1
print(total, items, table["a"], n)
`);
    assert.equal(result.error, null);
    assert.equal(result.stdout.trim(), "2 [0, 2, 4] 1 3");
  });

  it("forwards Game API calls to the RPC with plain values, in order", () => {
    const result = runPython(`
for i in range(2):
    move(North)
if can_harvest():
    harvest()
plant(Entities.Carrot)
`, { can_harvest: { ok: true, value: true }, move: { ok: true, value: true }, harvest: { ok: true, value: true }, plant: { ok: true, value: true } });
    assert.equal(result.error, null);
    assert.deepEqual(result.calls, [["move", ["up"]], ["move", ["up"]], ["can_harvest", []], ["harvest", []], ["plant", ["carrot"]]]);
  });

  it("exposes constants and namespaces from the registry", () => {
    const result = runPython(`print(North, East, South, West, Entities.Grass, Grounds.Soil, Items.Weird_Substance)`);
    assert.equal(result.stdout.trim(), "up right down left grass soil weird-substance");
  });

  it("lets optional TFWR parameters be left out: use_item(item) and use_item(item, n), measure() and measure(North)", () => {
    const result = runPython(`use_item(Items.Water)\nuse_item(Items.Water, 3)\nmeasure()\nmeasure(North)\nmeasure(None)`);
    assert.equal(result.error, null);
    assert.deepEqual(result.calls, [["use_item", ["water"]], ["use_item", ["water", 3]], ["measure", []], ["measure", ["up"]], ["measure", [null]]]);
  });

  it("checks argument counts including optional ones", () => {
    assert.match(runPython("use_item()").error!, /use_item\(\) takes 1 to 2 arguments but 0 were given/);
    assert.match(runPython("use_item(Items.Water, 1, 2)").error!, /takes 1 to 2 arguments but 3 were given/);
    assert.match(runPython("move()").error!, /move\(\) takes 1 argument but 0 were given/);
  });

  it("hands dict results (get_cost) to the program as a real dict", () => {
    const result = runPython(`cost = get_cost(Entities.Carrot)\nfor item in cost:\n    print(item, cost[item])`, {
      get_cost: { ok: true, value: { hay: 512, wood: 512 } },
    });
    assert.equal(result.stdout.trim(), "hay 512\nwood 512");
  });

  it("returns values to the program", () => {
    const result = runPython(`print(get_entity_type() == Entities.Grass, num_items(Items.Hay) + 1)`, {
      get_entity_type: { ok: true, value: "grass" }, num_items: { ok: true, value: 4 },
    });
    assert.equal(result.stdout.trim(), "True 5");
  });

  it("maps locked, bad-argument and other Game Core errors to distinct Python exceptions", () => {
    const locked = runPython("harvest()", { harvest: { ok: false, error: { code: "locked", message: 'harvest() is locked. Research "Grass" to unlock it.' } } });
    assert.match(locked.error!, /^APILockedError: harvest\(\) is locked/);
    const bad = runPython('move("sideways")', { move: { ok: false, error: { code: "bad_arguments", message: "move() expects North" } } });
    assert.match(bad.error!, /^ValueError: move\(\) expects North/);
    const other = runPython("till()", { till: { ok: false, error: { code: "limit_exceeded", message: "too many" } } });
    assert.match(other.error!, /^GameAPIError: too many/);
  });

  it("lets programs catch API errors, but a Stop cannot be swallowed by except Exception", () => {
    const caught = runPython(`
try:
    harvest()
except GameAPIError:
    print("caught")
`, { harvest: { ok: false, error: { code: "locked", message: "locked" } } });
    assert.equal(caught.stdout.trim(), "caught");

    const stopped = runPython(`
try:
    move(North)
except Exception:
    print("swallowed")
print("still running")
`, { move: { ok: false, error: { code: "stopped", message: "Program stopped." } } });
    assert.match(stopped.error!, /^KeyboardInterrupt/);
    assert.equal(stopped.stdout, "");
  });

  it("checks argument count and type in Python before calling Game Core", () => {
    const count = runPython("move()");
    assert.match(count.error!, /TypeError: move\(\) takes 1 argument but 0 were given/);
    const kind = runPython("move([1])");
    assert.match(kind.error!, /TypeError: move\(\) only accepts text, numbers, booleans or None, not list/);
    assert.deepEqual(count.calls, []);
    assert.deepEqual(kind.calls, []);
  });

  it("rejects imports, even hidden in functions, and dynamic code builtins", () => {
    assert.match(runPython("import os").error!, /^ImportError: Python imports are disabled in Verdant \(line 1\)/);
    assert.match(runPython("x = 1\nfrom math import sqrt").error!, /\(line 2\)/);
    assert.match(runPython("def f():\n    import sys\n").error!, /\(line 2\)/);
    assert.match(runPython('eval("1+1")').error!, /^PermissionError: The function 'eval'/);
    assert.match(runPython('exec("x=1")').error!, /PermissionError/);
    assert.match(runPython('__import__("os")').error!, /PermissionError/);
    assert.match(runPython('open("/etc/passwd")').error!, /NameError: name 'open' is not defined/);
  });

  it("reports Python syntax errors with the offending line", () => {
    const result = runPython("move(North)\nfor i in range(3)\n    move(East)\n");
    assert.match(result.error!, /^SyntaxError/);
    assert.deepEqual(result.calls, [], "nothing runs when the program does not parse");
  });

  it("gives every Run a fresh namespace", () => {
    const first = runPython("leaked = 1");
    const second = runPython("print('leaked' in globals())");
    assert.equal(first.error, null);
    assert.equal(second.stdout.trim(), "False");
  });

  it("keeps locked and unlocked APIs both defined so locked calls reach Game Core", () => {
    const result = runPython("harvest()\nplant(Entities.Grass)");
    assert.equal(result.error, null);
    assert.deepEqual(result.calls.map(([name]) => name), ["harvest", "plant"]);
  });

  it("flags unknown names as NameError, which is different from a locked API", () => {
    assert.match(runPython("fly(North)").error!, /^NameError: name 'fly' is not defined/);
  });
});

describe("formatPythonError", () => {
  it("keeps the last line and the user's line number", () => {
    const raw = `Traceback (most recent call last):
  File "/lib/python314.zip/_pyodide/_base.py", line 599, in eval_code_async
  File "main.py", line 3, in <module>
  File "main.py", line 7, in helper
ValueError: move() expects North, East, South, or West for "direction", got "sideways".
`;
    assert.deepEqual(formatPythonError(raw), {
      line: 7, message: 'ValueError: move() expects North, East, South, or West for "direction", got "sideways".',
    });
  });

  it("reads the line from restriction errors and tolerates plain text", () => {
    assert.deepEqual(formatPythonError("ImportError: Python imports are disabled in Verdant (line 4). Use the unlocked Game API."), {
      line: 4, message: "ImportError: Python imports are disabled in Verdant (line 4). Use the unlocked Game API.",
    });
    assert.deepEqual(formatPythonError("something odd"), { line: null, message: "something odd" });
  });
});
