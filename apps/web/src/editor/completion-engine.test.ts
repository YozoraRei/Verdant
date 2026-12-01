import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDefaultRegistry } from "../game-core/api/definitions.ts";
import { ProgressionState } from "../game-core/progression/progression-state.ts";
import { computeCompletions, enclosingCall, lexicalContextAt } from "./completion-engine.ts";

const registry = createDefaultRegistry();
const manifest = registry.pythonManifest();
const progression = new ProgressionState();
const apis = registry.describe(condition => condition.kind === "always" || progression.isUnlocked(condition.node));

/** `source` contains `|` where the caret is. */
function complete(source: string, explicit = false) {
  const pos = source.indexOf("|");
  const text = source.replace("|", "");
  const result = computeCompletions({ text, pos, explicit, apis, manifest });
  return { result, labels: result?.options.map(option => option.label) ?? [], text, pos };
}

describe("completion: Game API from the registry", () => {
  it("offers every registered API, unlocked first, with locked ones flagged and explained", () => {
    const { result, labels } = complete("h|");
    assert.deepEqual(labels.filter(label => registry.names().includes(label)), ["harvest"]);
    const harvest = result!.options.find(option => option.label === "harvest")!;
    assert.equal(harvest.locked, true);
    assert.match(harvest.detail, /locked/);
    assert.match(harvest.info, /Research "Grass" to unlock harvest\(\)\./);
    const move = complete("mo|").result!.options.find(option => option.label === "move")!;
    assert.equal(move.locked, false);
    assert.match(move.detail, /\(direction\)/);
    assert.match(move.info, /move\(direction\) -> bool/);
    assert.ok(move.boost > harvest.boost, "unlocked APIs rank above locked ones");
  });

  it("only ever offers APIs that exist in the registry (no hand-written list)", () => {
    const apiLabels = complete("", true).result!.options.filter(option => option.kind === "api").map(option => option.label).sort();
    assert.deepEqual(apiLabels, [...registry.names()].sort());
  });

  it("inserts a call with the caret inside the parentheses only when the API takes arguments", () => {
    const move = complete("mov|").result!.options.find(option => option.label === "move")!;
    assert.deepEqual([move.insert, move.cursor], ["move()", 5]);
    const harvest = complete("harv|").result!.options.find(option => option.label === "harvest")!;
    assert.deepEqual([harvest.insert, harvest.cursor], ["harvest()", 9]);
    const existing = complete("mov|(North)").result!.options.find(option => option.label === "move")!;
    assert.deepEqual([existing.insert, existing.cursor], ["move", 4], "does not add a second pair of parentheses");
  });

  it("offering a locked API never runs it: results are pure data", () => {
    const harvest = complete("harv|").result!.options[0];
    assert.equal(harvest.locked, true);
    assert.equal(harvest.insert, "harvest()");
  });

  it("reflects a newly unlocked API on the next call", () => {
    const unlocked = new ProgressionState();
    unlocked.unlock("Grass");
    const described = registry.describe(condition => condition.kind === "always" || unlocked.isUnlocked(condition.node));
    const result = computeCompletions({ text: "harv", pos: 4, explicit: false, apis: described, manifest })!;
    assert.equal(result.options.find(option => option.label === "harvest")!.locked, false);
  });
});

describe("completion: constants, namespaces and members", () => {
  it("move(Nor -> North", () => {
    assert.deepEqual(complete("move(Nor|").labels, ["North"]);
  });

  it("suggests direction constants first inside move(", () => {
    const labels = complete("move(|", true).labels;
    assert.deepEqual(labels.slice(0, 4).sort(), ["East", "North", "South", "West"]);
  });

  it("suggests Entities first inside plant(", () => {
    assert.equal(complete("plant(|", true).labels[0], "Entities");
  });

  it("plant(Entities.Ca -> only Carrot, and Entities. lists real members", () => {
    assert.deepEqual(complete("plant(Entities.Ca|").labels.sort(), ["Cactus", "Carrot"]);
    assert.deepEqual(complete("Entities.|").labels.sort(), ["Apple", "Bush", "Cactus", "Carrot", "Dead_Pumpkin", "Dinosaur", "Grass", "Hedge", "Pumpkin", "Sunflower", "Treasure", "Tree"]);
    assert.deepEqual(complete("Grounds.S|").labels, ["Soil"]);
    assert.ok(complete("Items.|").labels.includes("Weird_Substance"));
    assert.equal(complete("Items.Ha|").result!.from, "Items.Ha|".indexOf("|") - 2, "replaces only the typed member prefix");
  });

  it("offers nothing after a dot on something that is not a registered namespace", () => {
    assert.equal(complete("foo.|").result, null);
    assert.equal(complete("Entities.Grass.|").result, null);
    assert.equal(complete("x = 3.|").result, null);
    assert.equal(complete("Entities.Zzz|").result, null);
  });
});

describe("completion: Python built-ins and keywords", () => {
  it("for step in ran -> range()", () => {
    const { result } = complete("for step in ran|");
    const range = result!.options.find(option => option.label === "range")!;
    assert.deepEqual([range.insert, range.cursor], ["range()", 6]);
  });

  it("completes print, len, enumerate and the keywords", () => {
    assert.ok(complete("pri|").labels.includes("print"));
    assert.ok(complete("le|").labels.includes("len"));
    assert.ok(complete("enu|").labels.includes("enumerate"));
    assert.deepEqual(complete("whi|").labels, ["while"]);
    assert.ok(complete("el|").labels.includes("elif") && complete("el|").labels.includes("else"));
    assert.ok(complete("Tr|").labels.includes("True"));
    assert.ok(complete("Non|").labels.includes("None"));
    assert.ok(complete("ret|").labels.includes("return"));
  });

  it("never suggests things that are not supported: import, eval, exec, open, input", () => {
    for (const unsupported of ["import", "from", "eval", "exec", "open", "input", "compile", "__import__"]) {
      const labels = complete("", true).labels;
      assert.ok(!labels.includes(unsupported), unsupported);
    }
    assert.equal(complete("impo|").result, null);
    assert.equal(complete("ev|").result, null);
  });
});

describe("completion: context", () => {
  it("is silent inside comments and string literals, including triple-quoted strings", () => {
    assert.equal(complete("# mov|").result, null);
    assert.equal(complete('print("mov|")').result, null);
    assert.equal(complete("print('mov|").result, null);
    assert.equal(complete('"""\nmov|\n"""').result, null);
    assert.equal(complete('x = """abc\nmov|').result, null);
  });

  it("works again after a comment line, a closed string or a closed docstring", () => {
    assert.ok(complete("# note\nmov|").labels.includes("move"));
    assert.ok(complete('print("hi"); mov|').labels.includes("move"));
    assert.ok(complete('"""doc"""\nmov|').labels.includes("move"));
    assert.ok(complete("print('it\\'s'); mov|").labels.includes("move"));
  });

  it("does not trigger on an empty word unless explicitly requested", () => {
    assert.equal(complete("|").result, null);
    assert.equal(complete("move(|").result, null);
    assert.ok(complete("|", true).result !== null);
  });

  it("does not suggest names while defining one, or inside numbers", () => {
    assert.equal(complete("def mo|").result, null);
    assert.equal(complete("for st|").result, null);
    assert.equal(complete("x = 12ab|").result, null);
  });

  it("works on later lines and with indentation", () => {
    assert.ok(complete("for i in range(3):\n    mov|").labels.includes("move"));
  });
});

describe("lexicalContextAt / enclosingCall", () => {
  it("classifies positions", () => {
    assert.equal(lexicalContextAt("x = 1 # c", 9), "comment");
    assert.equal(lexicalContextAt("x = 'a", 6), "string");
    assert.equal(lexicalContextAt("x = 'a'\ny", 9), "code");
    assert.equal(lexicalContextAt("'unterminated\ny", 15), "code");
  });

  it("finds the call and argument index", () => {
    assert.deepEqual(enclosingCall("move("), { callee: "move", argIndex: 0 });
    assert.deepEqual(enclosingCall("f(a, g(b), "), { callee: "f", argIndex: 2 });
    assert.equal(enclosingCall("move(North)"), null);
    assert.equal(enclosingCall("x = "), null);
  });
});
