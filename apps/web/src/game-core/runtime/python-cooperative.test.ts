import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createGame, seededRandom } from "../../test-support/python-harness.ts";
import { createDefaultRegistry } from "../api/definitions.ts";
import { computeCompletions } from "../../editor/completion-engine.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const referenceDoc = read("../../../../../docs/TFWR_REFERENCE_SCRIPTS.md");
const pythonBlocks = (text: string) => [...text.matchAll(/```python\n([\s\S]*?)```/g)].map(match => match[1]!.trimEnd());
const references = pythonBlocks(referenceDoc);
const nQueens = references.at(-1)!;

const succeeds = async (source: string, modules?: Record<string, string>) => {
  const game = createGame();
  const result = await game.run(source, modules);
  assert.deepEqual(result.errors, []);
  assert.equal(result.outcome, "completed");
  return { ...game, output: result.output.map(line => line.replace(/^\[Drone \d+\] /, "")) };
};
const fails = async (source: string, message: RegExp) => {
  const result = await createGame().run(source);
  assert.equal(result.outcome, "error");
  assert.match(result.errors.join("\n"), message);
};

describe("cooperative runtime: callbacks and suspending functions", () => {
  it("runs a worker passed through several helpers, in call order", async () => {
    const { output, drone } = await succeeds(`
def step(direction):
    move(direction)
    print(get_pos_x(), get_pos_y())

def inner(fn, arg):
    fn(arg)

def outer(fn, args):
    for arg in args:
        inner(fn, arg)

outer(step, [East, East, North])
`);
    assert.deepEqual(output, ["1 0", "2 0", "2 1"]);
    assert.deepEqual(drone.position, [2, 1]);
  });

  it("supports callbacks without loops in the helper, stored in containers, keywords and nested closures", async () => {
    const { drone } = await succeeds(`
def east():
    move(East)

def apply(fn):
    return fn()

def make(fn):
    def wrapper():
        def nested():
            apply(fn)
        nested()
    return wrapper

table = {"e": east}
alias = east
table["e"]()
alias()
apply(fn=east)
make(east)()
`);
    assert.deepEqual(drone.position, [0, 0]);
  });

  it("returns each Drone's own result through wait_for and copies arguments", async () => {
    const { output } = await succeeds(`
def go_east(n):
    for i in range(n):
        move(East)
    return "east", get_pos_x()

def go_north(n):
    for i in range(n):
        move(North)
    return "north", get_pos_y()

def job_for(worker, values):
    def job(extra):
        extra.append(99)
        return worker(values[0])
    return job

shared = []
a = spawn_drone(job_for(go_east, [1]), shared)
b = spawn_drone(job_for(go_north, [2]), shared)
print(wait_for(a))
print(wait_for(b))
print(shared)
`);
    assert.deepEqual(output, ["('east', 1)", "('north', 2)", "[]"]);
  });

  it("runs workers from an imported module as callbacks", async () => {
    const { drone } = await succeeds(`
from lib import twice, east
twice(east)
`, { lib: "def east():\n    move(East)\n\ndef twice(fn):\n    fn()\n    fn()\n" });
    assert.deepEqual(drone.position, [2, 0]);
  });

  it("keeps ordinary callbacks working", async () => {
    const { output } = await succeeds(`
def negate(value):
    return -value

print(sorted([1, 3, 2], key=negate), list(map(negate, [1, 2])))
`);
    assert.deepEqual(output, ["[3, 2, 1] [-1, -2]"]);
  });

  it("reports clear errors instead of silently skipping a suspending call", async () => {
    const worker = "def east(x=0):\n    move(East)\n    return x\n";
    await fails(worker + "print(sorted([1], key=east))", /cannot run inside/);
    await fails(worker + "print(list(map(east, [1])))", /cannot run inside/);
    await fails(worker + "def apply(fn):\n    return (lambda: fn())()\napply(east)", /cannot run inside/);
    await fails(worker + "def apply(fn):\n    return [fn(i) for i in range(2)]\napply(east)", /cannot run inside/);
    await fails(worker + "print([east(i) for i in range(2)])", /comprehensions are not supported/);
    await fails("def apply(fn):\n    fn()\napply(harvest)", /called directly/);
  });
});

describe("Game API names used by the reference scripts", () => {
  const manifest = createDefaultRegistry().pythonManifest();
  const unimplemented = ["set_world_size", "n_queens_solved"];

  it("resolves every API, constant and namespace member in every script", () => {
    const apis = new Set(manifest.apis.map(api => api.name));
    for (const [index, script] of references.entries()) {
      for (const [, namespace, member] of script.matchAll(/\b(Entities|Grounds|Items|Unlocks|Hats)\.(\w+)/g)) {
        assert.ok(member! in (manifest.namespaces[namespace!] ?? {}), `script ${index + 1}: ${namespace}.${member}`);
      }
      const code = script.replace(/#.*$/gm, "").replace(/"[^"\n]*"/g, "");
      const defined = new Set([...code.matchAll(/\bdef (\w+)/g)].flatMap(match => [match[1]!]));
      const callbacks = new Set(["fn", "worker_fn", "job", "print", "range", "len", "min", "max", "abs", "list", "any", "all", "RuntimeError", "if", "and", "not", "in"]);
      for (const [, name] of code.matchAll(/(?<![.\w])([A-Za-z_]\w*)\(/g)) {
        assert.ok(apis.has(name!) || name === "set_world_size" || defined.has(name!) || callbacks.has(name!), `script ${index + 1}: ${name}()`);
      }
    }
  });

  it("does not expose unimplemented names", () => {
    const names = [...manifest.apis.map(api => api.name), ...Object.keys(manifest.namespaces), ...Object.keys(manifest.constants)];
    for (const name of unimplemented) assert.ok(!names.includes(name), name);
  });

  it("offers the namespaces in autocomplete", () => {
    const labels = (text: string) => computeCompletions({ text, pos: text.length, explicit: true, apis: [], manifest })?.options.map(option => option.label) ?? [];
    assert.ok(labels("plant(Ent").includes("Entities"));
    assert.ok(labels("plant(Entities.").includes("Carrot"));
    assert.ok(!labels("car").includes("carrot"));
  });

  it("compiles and starts every reference script without continuation errors", { timeout: 60_000 }, async () => {
    for (const [index, script] of references.slice(0, -1).entries()) {
      const game = createGame();
      const timer = setTimeout(() => game.runtime.stop(), 1_500);
      const result = await game.run(script);
      clearTimeout(timer);
      // Endless scripts end by Stop.
      assert.deepEqual(result.errors, [], `script ${index + 1}`);
    }
  });
});

describe("N-Queens reference script", () => {

  it("is identical in the docs and the editor default", () => {
    assert.equal(pythonBlocks(read("../../../../../docs/N_QUEENS.md")).at(-1), nQueens);
    assert.ok(read("../../App.tsx").includes(JSON.stringify(nQueens)));
  });

  const solves = async (size: number, random: () => number) => {
    const game = createGame({ size, random });
    const result = await game.run(nQueens);
    assert.deepEqual(result.errors, [], `size ${size}`);
    assert.equal(game.farm.scarecrows.length, size);
    assert.equal(game.farm.nQueensSolved, true);
    return game.farm.scarecrows[0]!;
  };
  // The game picks the first tile as pool[floor(random * length)].
  const at = (fraction: number) => () => fraction;

  for (const size of [1, 4, 5, 8]) {
    it(`solves a ${size}x${size} farm from corner, edge and inner first tiles`, { timeout: 60_000 }, async () => {
      const seen = new Set<string>();
      for (const fraction of [0, 0.25, 0.5, 0.75, 0.999999]) seen.add(String(await solves(size, at(fraction))));
      if (size > 1) assert.ok(seen.size > 2);
    });
  }

  it("solves the game's 32x32 farm", { timeout: 120_000 }, async () => {
    for (const fraction of [0, 31 / 1024, 0.999999]) await solves(32, at(fraction));
    await solves(32, seededRandom(7));
  });

  it("places nothing where no solution exists", async () => {
    for (const size of [2, 3]) {
      const game = createGame({ size });
      assert.equal((await game.run(nQueens)).outcome, "completed");
      assert.equal(game.farm.scarecrows.length, 0);
    }
  });
});

describe("action limit", () => {
  it("lets one Drone run far more than 500 actions", { timeout: 60_000 }, async () => {
    const { runtime } = await succeeds("for i in range(1500):\n    move(East)\n");
    assert.equal(runtime.getSnapshot().actionsCompleted, 1500);
  });
});

describe("Dinosaur Hat", () => {
  it("grows a tail from apples, blocks edges and pays n² Bone", async () => {
    const { output, farm } = await succeeds(`
change_hat(Hats.Dinosaur_Hat)
print(get_entity_type() == Entities.Apple, measure() != None, can_move(West), move(West))
move(East)
print(get_pos_x(), move(West))
change_hat(Hats.Straw_Hat)
print(num_items(Items.Bone), can_move(West))
`);
    assert.deepEqual(output, ["True True False False", "1 True", "1 True"]);
    assert.equal(farm.itemCount("cactus"), 100_000 - 2 * 64);
  });

  it("harvests Bone with the Bone reference script", { timeout: 60_000 }, async () => {
    const game = createGame();
    const timer = setTimeout(() => game.runtime.stop(), 3_000);
    const result = await game.run(references[6]!);
    clearTimeout(timer);
    assert.deepEqual(result.errors, []);
    assert.ok(game.farm.itemCount("bone") > 0);
  });

  it("runs more than 10,000 queries", { timeout: 60_000 }, async () => {
    await succeeds("for i in range(10500):\n    get_pos_x()\n");
  });
});
