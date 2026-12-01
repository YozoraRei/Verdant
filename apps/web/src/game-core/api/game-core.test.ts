import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DroneController } from "../drone/drone-controller.ts";
import { FarmState } from "../farm/farm-state.ts";
import type { Inventory } from "../farm/items.ts";
import { ProgressionState } from "../progression/progression-state.ts";
import type { ActionEffect, GameApiResponse } from "./api-types.ts";
import { createDefaultRegistry } from "./definitions.ts";
import { GameCore, RunBudget, type GameAnimator } from "./game-core.ts";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

class RecordingAnimator implements GameAnimator {
  readonly effects: ActionEffect[] = [];
  /** When set, play() stays pending until release() or abort. */
  hold = false;
  #release: (() => void) | null = null;
  play(effect: ActionEffect, signal: AbortSignal): Promise<void> {
    this.effects.push(effect);
    if (!this.hold) return Promise.resolve();
    return new Promise(resolve => {
      this.#release = resolve;
      signal.addEventListener("abort", () => resolve(), { once: true });
    });
  }
  release(): void { this.#release?.(); this.#release = null; }
}

const ALL_NODES = ["Grass", "Plant", "Carrots", "Operators", "Senses"];
const FARMING_NODES = [...ALL_NODES, "Watering", "Fertilizer", "Trees", "Pumpkins", "Sunflowers", "Cactus", "Debug", "Timing", "Variables", "Lists", "Dictionaries", "Costs"];

function setup(options: { unlock?: readonly string[]; inventory?: Inventory } = {}) {
  const drone = new DroneController({ width: 3, height: 3 });
  const farm = new FarmState(drone.bounds, options.inventory, { random: () => 0 });
  const progression = new ProgressionState();
  for (const node of options.unlock ?? []) assert.equal(progression.unlock(node).ok, true, `unlock ${node}`);
  const animator = new RecordingAnimator();
  const core = new GameCore({ drone, farm, progression, registry: createDefaultRegistry(), animator });
  const controller = new AbortController();
  const call = (name: string, ...args: unknown[]): Promise<GameApiResponse> =>
    core.call(name, args, { signal: controller.signal, budget: new RunBudget() });
  return { drone, farm, progression, animator, core, call, abort: () => controller.abort() };
}

const ok = (value: unknown) => ({ ok: true, value });
const failure = (response: GameApiResponse) => {
  assert.equal(response.ok, false);
  return response.ok ? never() : response.error;
};
function never(): never { throw new Error("unreachable"); }

describe("Game API: authorization", () => {
  it("executes an unlocked API", async () => {
    const { call, drone } = setup();
    assert.deepEqual(await call("move", "up"), ok(true));
    assert.deepEqual(drone.position, [0, 1]);
  });

  it("rejects a locked API with a message that names what to research, and changes nothing", async () => {
    const { call, farm } = setup();
    const error = failure(await call("harvest"));
    assert.equal(error.code, "locked");
    assert.match(error.message, /harvest\(\) is locked\. Research "Grass" to unlock it\./);
    assert.equal(farm.tick, 0);
    assert.equal(farm.itemCount("hay"), 0);
  });

  it("tells an unknown function apart from a locked one, with a spelling hint", async () => {
    const { call } = setup();
    const error = failure(await call("mov", "up"));
    assert.equal(error.code, "unknown_api");
    assert.match(error.message, /Did you mean move\(\)\?/);
  });

  it("unlocking mid-session takes effect on the next call and keeps farm state", async () => {
    const { call, progression, farm, drone } = setup();
    await call("move", "right");
    assert.equal(failure(await call("harvest")).code, "locked");
    const tickBefore = farm.tick;
    const positionBefore = drone.position;
    progression.unlock("Grass");
    assert.equal(farm.tick, tickBefore);
    assert.deepEqual(drone.position, positionBefore);
    assert.deepEqual(await call("harvest"), ok(true));
  });

  it("locks plant() entities by their own research node", async () => {
    const { call, farm } = setup({ unlock: ["Grass", "Plant"] });
    const error = failure(await call("plant", "carrot"));
    assert.equal(error.code, "locked");
    assert.match(error.message, /Carrot cannot be planted yet\. Research "Carrots"/);
    assert.equal(farm.itemCount("hay"), 0);
  });
});

describe("Game API: argument validation", () => {
  it("rejects wrong argument counts and values without side effects", async () => {
    const { call, drone, farm } = setup({ unlock: ALL_NODES });
    assert.match(failure(await call("move")).message, /move\(\) takes 1 argument but 0 were given/);
    assert.match(failure(await call("harvest", "x")).message, /harvest\(\) takes 0 arguments but 1 was given/);
    assert.match(failure(await call("move", "diagonal")).message, /expects North, East, South, or West for "direction", got "diagonal"/);
    assert.match(failure(await call("move", 3)).message, /got 3/);
    assert.match(failure(await call("plant", "banana")).message, /Entities\.Apple, Entities\.Bush/);
    assert.equal(failure(await call("num_items", "gold-bar")).code, "bad_arguments");
    assert.deepEqual(drone.position, [0, 0]);
    assert.equal(farm.tick, 0);
  });

  it("does not spend the Run budget on rejected calls", async () => {
    const { core, abort } = setup();
    const budget = new RunBudget({ actions: 1, queries: 1 });
    const signal = new AbortController().signal;
    void abort;
    await core.call("move", ["sideways"], { signal, budget });
    assert.deepEqual(await core.call("move", ["up"], { signal, budget }), ok(true));
    assert.equal(failure(await core.call("move", ["up"], { signal, budget })).code, "limit_exceeded");
  });
});

describe("Game API: Core group", () => {
  it("reports world size and position from real state", async () => {
    const { call } = setup({ unlock: ["Plant", "Operators", "Senses"] });
    assert.deepEqual(await call("get_world_size"), ok(3));
    await call("move", "right");
    await call("move", "up");
    await call("move", "up");
    assert.deepEqual(await call("get_pos_x"), ok(1));
    assert.deepEqual(await call("get_pos_y"), ok(2));
    await call("move", "left");
    await call("move", "left");
    assert.deepEqual(await call("get_pos_x"), ok(2), "movement wraps around the farm");
  });

  it("a successful action costs 200 ticks, a query 1 tick", async () => {
    const { call, farm } = setup({ unlock: ["Plant", "Operators", "Senses"] });
    await call("move", "up");
    await call("move", "up");
    assert.equal(farm.tick, 400);
    await call("get_pos_x");
    await call("get_world_size");
    assert.equal(farm.tick, 402);
  });

  it("can_move is True on the wrapping farm", async () => {
    const { call } = setup();
    assert.deepEqual(await call("can_move", "up"), ok(true));
    assert.equal(failure(await call("can_move", "sideways")).code, "bad_arguments");
  });
});

describe("Game API: Farming group", () => {
  it("can_harvest reads the farm state", async () => {
    const { call, farm } = setup({ unlock: ALL_NODES });
    assert.deepEqual(await call("can_harvest"), ok(true));
    await call("harvest");
    assert.deepEqual(await call("can_harvest"), ok(true), "the 200-tick harvest already covers grass's 0.5 s regrowth");
    await call("till");
    await call("till"); // fresh grass, still growing
    assert.deepEqual(await call("can_harvest"), ok(true), "tilling takes 200 ticks each");
    farm.tillAt([0, 0]);
    farm.tillAt([0, 0]);
    assert.deepEqual(await call("can_harvest"), ok(false), "fresh grass has not had any time yet");
    farm.advance(200);
    assert.deepEqual(await call("can_harvest"), ok(true));
  });

  it("harvest removes the entity, updates the inventory and plays the harvest effect", async () => {
    const { call, farm, animator, drone } = setup({ unlock: ALL_NODES });
    assert.deepEqual(await call("harvest"), ok(true));
    assert.equal(farm.itemCount("hay"), 1);
    assert.deepEqual(animator.effects, [{ kind: "harvest", at: drone.position, entity: "grass", success: true }]);
    assert.deepEqual(await call("num_items", "hay"), ok(1));
  });

  it("harvesting an entity that is not ready destroys it: True, 200 ticks, no yield", async () => {
    const { call, farm, animator } = setup({ unlock: ALL_NODES });
    await call("plant", "bush");
    const tickBefore = farm.tick;
    assert.deepEqual(await call("can_harvest"), ok(false));
    assert.deepEqual(await call("harvest"), ok(true));
    assert.equal(farm.itemCount("wood"), 0);
    assert.equal(farm.tick, tickBefore + 1 + 200);
    assert.equal(animator.effects.length, 2);
  });

  it("harvest on an empty tile returns False and costs 1 tick", async () => {
    const { call, farm, animator } = setup({ unlock: ALL_NODES });
    await call("till");
    animator.effects.length = 0;
    const tickBefore = farm.tick;
    assert.deepEqual(await call("harvest"), ok(false));
    assert.equal(farm.tick, tickBefore + 1);
    assert.deepEqual(animator.effects, [], "nothing happened, so there is nothing to animate");
  });

  it("till toggles the ground, clears the tile and reports it through get_ground_type/get_entity_type", async () => {
    const { call } = setup({ unlock: ALL_NODES });
    assert.deepEqual(await call("get_ground_type"), ok("grassland"));
    assert.deepEqual(await call("get_entity_type"), ok("grass"));
    assert.deepEqual(await call("till"), ok(null));
    assert.deepEqual(await call("get_ground_type"), ok("soil"));
    assert.deepEqual(await call("get_entity_type"), ok(null));
  });

  it("plant updates the farm and pays the cost; a second plant on the same tile fails", async () => {
    const { call, farm } = setup({ unlock: ALL_NODES, inventory: { hay: 600, wood: 600 } });
    await call("till");
    assert.deepEqual(await call("plant", "carrot"), ok(true));
    assert.equal(farm.itemCount("hay"), 88);
    assert.equal(farm.itemCount("wood"), 88);
    assert.deepEqual(await call("get_entity_type"), ok("carrot"));
    assert.deepEqual(await call("can_harvest"), ok(false));
    const tickBefore = farm.tick;
    assert.deepEqual(await call("plant", "carrot"), ok(false));
    assert.equal(farm.tick, tickBefore + 1, "a failed plant costs 1 tick");
    assert.equal(farm.itemCount("hay"), 88);
  });

  it("a full harvest loop works end to end", async () => {
    const { call, farm } = setup({ unlock: ALL_NODES, inventory: { hay: 512, wood: 512 } });
    await call("till");
    await call("plant", "carrot");
    for (let i = 0; i < 12; i += 1) await call("move", i % 2 === 0 ? "right" : "left"); // 12 x 200 ticks = 6 s
    assert.deepEqual(await call("can_harvest"), ok(true));
    assert.deepEqual(await call("harvest"), ok(true));
    assert.equal(farm.itemCount("carrot"), 1);
  });
});

describe("Game API: ordering, stop and consistency", () => {
  it("commits state before the animation and keeps it when the animation is aborted (Stop)", async () => {
    const { core, animator, drone, farm } = setup();
    animator.hold = true;
    const controller = new AbortController();
    const pending = core.call("move", ["up"], { signal: controller.signal, budget: new RunBudget() });
    await tick();
    assert.deepEqual(drone.position, [0, 1], "state is committed while the animation is still pending");
    assert.equal(farm.tick, 200);
    let settled = false;
    void pending.then(() => { settled = true; });
    await tick();
    assert.equal(settled, false, "the call does not return before its animation finishes");
    controller.abort();
    assert.deepEqual(await pending, ok(true));
    assert.deepEqual(drone.position, [0, 1]);
  });

  it("notifies listeners after the commit and before the animation resolves", async () => {
    const { core, animator, drone } = setup();
    animator.hold = true;
    const seen: Array<readonly [number, number]> = [];
    core.onCommit(() => seen.push(drone.position));
    const pending = core.call("move", ["right"], { signal: new AbortController().signal, budget: new RunBudget() });
    await tick();
    assert.deepEqual(seen, [[1, 0]]);
    animator.release();
    await pending;
  });

  it("a handler failure leaves state untouched and is reported, never thrown", async () => {
    const { core, drone, farm } = setup();
    const registry = createDefaultRegistry().register({
      name: "explode", group: "core", kind: "action", summary: "x", params: [], returns: "None",
      unlock: { kind: "always" }, ticks: 1, handler: () => { throw new Error("boom"); },
    });
    const exploding = new GameCore({ drone, farm, progression: new ProgressionState(), registry, animator: new RecordingAnimator() });
    const response = await exploding.call("explode", [], { signal: new AbortController().signal, budget: new RunBudget() });
    assert.deepEqual(response, { ok: false, error: { code: "internal", message: "boom" } });
    assert.equal(farm.tick, 0);
    void core;
  });

  it("enforces the per-Run action budget", async () => {
    const { core } = setup();
    const budget = new RunBudget({ actions: 2, queries: 10 });
    const signal = new AbortController().signal;
    await core.call("move", ["up"], { signal, budget });
    await core.call("move", ["up"], { signal, budget });
    const error = failure(await core.call("move", ["up"], { signal, budget }));
    assert.equal(error.code, "limit_exceeded");
    assert.match(error.message, /500 game actions per Run/);
  });

  it("requires a square farm and matching bounds", () => {
    const registry = createDefaultRegistry();
    const animator = new RecordingAnimator();
    const rect = { width: 2, height: 3 };
    assert.throws(() => new GameCore({ drone: new DroneController(rect), farm: new FarmState(rect), progression: new ProgressionState(), registry, animator }), /square/);
    assert.throws(() => new GameCore({ drone: new DroneController({ width: 2, height: 2 }), farm: new FarmState({ width: 3, height: 3 }), progression: new ProgressionState(), registry, animator }), /same bounds/);
  });
});

describe("Game API: Run budget is only charged for calls that pass every check", () => {
  const FULL = { actions: 10, queries: 10 };
  const run = async (options: Parameters<typeof setup>[0], name: string, ...args: unknown[]) => {
    const { core } = setup(options);
    const budget = new RunBudget(FULL);
    const response = await core.call(name, args, { signal: new AbortController().signal, budget });
    return { response, budget };
  };

  it("unknown API: nothing charged", async () => {
    const { response, budget } = await run({}, "teleport", "up");
    assert.equal(failure(response).code, "unknown_api");
    assert.deepEqual(budget.remaining, FULL);
  });

  it("locked API: nothing charged", async () => {
    const { response, budget } = await run({}, "harvest");
    assert.equal(failure(response).code, "locked");
    assert.deepEqual(budget.remaining, FULL);
  });

  it("bad arguments: nothing charged", async () => {
    const { response, budget } = await run({}, "move", "sideways");
    assert.equal(failure(response).code, "bad_arguments");
    assert.deepEqual(budget.remaining, FULL);
  });

  it("plant(): unlocked API but locked entity is rejected by validation before any charge or state change", async () => {
    const { core, farm } = setup({ unlock: ["Grass", "Plant"], inventory: { hay: 5 } });
    const budget = new RunBudget(FULL);
    const response = await core.call("plant", ["carrot"], { signal: new AbortController().signal, budget });
    assert.equal(failure(response).code, "locked");
    assert.deepEqual(budget.remaining, FULL);
    assert.equal(farm.tick, 0);
    assert.equal(farm.itemCount("hay"), 5);
  });

  it("valid action: charged exactly once; valid query: charged to the query budget only", async () => {
    const action = await run({}, "move", "up");
    assert.deepEqual(action.budget.remaining, { actions: 9, queries: 10 });
    const query = await run({}, "get_world_size");
    assert.deepEqual(query.budget.remaining, { actions: 10, queries: 9 });
  });

  it("an action that returns False (nothing to harvest) is still a real action and is charged", async () => {
    const { core } = setup({ unlock: ["Grass", "Plant", "Carrots"] });
    const budget = new RunBudget(FULL);
    const signal = new AbortController().signal;
    await core.call("till", [], { signal, budget });
    assert.deepEqual(await core.call("harvest", [], { signal, budget }), ok(false));
    assert.equal(budget.remaining.actions, 8);
  });

  it("a failing animation keeps the committed state, charges once, and reports a clear error", async () => {
    const { drone, farm, progression } = setup();
    const failing: GameAnimator = { play: () => Promise.reject(new Error("renderer lost")) };
    const core = new GameCore({ drone, farm, progression, registry: createDefaultRegistry(), animator: failing });
    const budget = new RunBudget(FULL);
    const error = failure(await core.call("move", ["up"], { signal: new AbortController().signal, budget }));
    assert.equal(error.code, "animation_failed");
    assert.match(error.message, /move\(\) completed, but its animation failed: renderer lost/);
    assert.deepEqual(drone.position, [0, 1]);
    assert.equal(farm.tick, 200);
    assert.deepEqual(budget.remaining, { actions: 9, queries: 10 });
  });
});

describe("Game API: TFWR extensions", () => {
  it("get_water reads the ground; use_item(Items.Water) waters it for 200 ticks, n times", async () => {
    const { call, farm } = setup({ unlock: [...FARMING_NODES], inventory: { water: 3 } });
    assert.deepEqual(await call("get_water"), ok(0));
    assert.deepEqual(await call("use_item", "water"), ok(true));
    const water = await call("get_water");
    assert.ok(water.ok && typeof water.value === "number" && Math.abs(water.value - 0.25) < 0.01, JSON.stringify(water));
    assert.deepEqual(await call("use_item", "water", 2), ok(true));
    assert.equal(farm.itemCount("water"), 0);
    const tick = farm.tick;
    assert.deepEqual(await call("use_item", "water"), ok(false));
    assert.equal(farm.tick, tick + 1, "a failed use_item costs 1 tick");
  });

  it("use_item validates n, the item and its unlock", async () => {
    const { call } = setup({ unlock: [...ALL_NODES] });
    assert.equal(failure(await call("use_item", "water", 0)).code, "bad_arguments");
    assert.equal(failure(await call("use_item", "water", 1.5)).code, "bad_arguments");
    assert.equal(failure(await call("use_item", "water", "2")).code, "bad_arguments");
    assert.equal(failure(await call("use_item", "water", null, 1)).code, "bad_arguments");
    assert.match(failure(await call("use_item", "water")).message, /Research "Watering"/);
    assert.equal(failure(await call("use_item", "weird-substance")).code, "unsupported");
    assert.deepEqual(await call("use_item", "hay"), ok(false), "hay is not a usable item");
    assert.deepEqual(await call("use_item", "hay", null), ok(false));
  });

  it("measure() reads the tile or a neighbour (None = the tile itself) and swap() sorts cacti", async () => {
    const drone = new DroneController({ width: 3, height: 3 });
    const farm = new FarmState(drone.bounds, { pumpkin: 128 }, { random: () => 0.5 });
    const progression = new ProgressionState();
    for (const node of FARMING_NODES) progression.unlock(node);
    const core = new GameCore({ drone, farm, progression, registry: createDefaultRegistry(), animator: new RecordingAnimator() });
    const call = (name: string, ...args: unknown[]) => core.call(name, args, { signal: new AbortController().signal, budget: new RunBudget() });
    assert.deepEqual(await call("measure"), ok(null), "grass has nothing to measure");
    farm.tillAt([0, 0]); farm.plantAt([0, 0], "cactus");
    farm.tillAt([1, 0]); farm.plantAt([1, 0], "cactus");
    assert.deepEqual(await call("measure"), ok(5));
    assert.deepEqual(await call("measure", "right"), ok(5));
    assert.deepEqual(await call("measure", null), ok(5));
    assert.deepEqual(await call("measure", "left"), ok(null), "(2, 0) wraps and holds grass");
    const tick = farm.tick;
    assert.deepEqual(await call("swap", "right"), ok(true));
    assert.equal(farm.tick, tick + 200);
    assert.deepEqual(await call("swap", "up"), ok(false), "(0, 1) holds grass");
    assert.equal(farm.tick, tick + 201);
  });

  it("plant() refuses entities that are not plants (maze/dinosaur parts, dead pumpkins) with an unsupported error", async () => {
    const { call, farm } = setup({ unlock: ALL_NODES, inventory: { "weird-substance": 100 } });
    for (const entity of ["hedge", "treasure", "apple", "dinosaur", "dead-pumpkin"]) assert.equal(failure(await call("plant", entity)).code, "unsupported", entity);
    assert.equal(farm.tick, 0);
    assert.equal(farm.itemCount("weird-substance"), 100);
  });

  it("plant(Entities.Bush) and plant(Entities.Tree) work on grassland over the grass; trees need their unlock", async () => {
    const { call, farm } = setup({ unlock: [...ALL_NODES] });
    assert.deepEqual(await call("plant", "bush"), ok(true));
    assert.deepEqual(await call("get_entity_type"), ok("bush"));
    assert.match(failure(await call("plant", "tree")).message, /Research "Trees"/);
    void farm;
  });

  it("get_tick_count and get_time are free and count from the start of the Run", async () => {
    const { core, farm } = setup({ unlock: [...FARMING_NODES] });
    farm.advance(1000); // time before the Run
    const budget = new RunBudget();
    const run = (name: string, ...args: unknown[]) => core.call(name, args, { signal: new AbortController().signal, budget });
    assert.deepEqual(await run("get_tick_count"), ok(0));
    await run("move", "up");
    assert.deepEqual(await run("get_tick_count"), ok(200));
    assert.deepEqual(await run("get_tick_count"), ok(200), "free: asking costs nothing");
    assert.deepEqual(await run("get_time"), ok(farm.seconds));
    assert.ok(Math.abs(farm.seconds - 3) < 1e-9);
  });

  it("num_unlocked reports 1 or 0 for unlocks, entities, grounds and items", async () => {
    const { call, progression } = setup({ unlock: ALL_NODES });
    assert.deepEqual(await call("num_unlocked", "Senses"), ok(1));
    assert.deepEqual(await call("num_unlocked", "Trees"), ok(0));
    assert.deepEqual(await call("num_unlocked", "tree"), ok(0));
    assert.deepEqual(await call("num_unlocked", "carrot"), ok(1));
    assert.deepEqual(await call("num_unlocked", "pumpkin"), ok(0));
    assert.deepEqual(await call("num_unlocked", "grass"), ok(1));
    assert.deepEqual(await call("num_unlocked", "grassland"), ok(1));
    assert.equal(failure(await call("num_unlocked", "banana")).code, "bad_arguments");
    progression.unlock("Watering");
    assert.deepEqual(await call("num_unlocked", "water"), ok(1));
  });

  it("get_cost returns the planting cost as a dict (Costs unlock); unlock costs are unsupported", async () => {
    const { call } = setup({ unlock: [...ALL_NODES] });
    assert.match(failure(await call("get_cost", "carrot")).message, /Research "Costs"/);
    const unlocked = setup({ unlock: [...FARMING_NODES] });
    assert.deepEqual(await unlocked.call("get_cost", "carrot"), ok({ hay: 512, wood: 512 }));
    assert.deepEqual(await unlocked.call("get_cost", "pumpkin"), ok({ carrot: 512 }));
    assert.deepEqual(await unlocked.call("get_cost", "tree"), ok({}));
    assert.equal(failure(await unlocked.call("get_cost", "Carrots")).code, "unsupported");
    assert.equal(failure(await unlocked.call("get_cost", "hay")).code, "unsupported");
  });

  it("water and fertilizer start arriving after their research node is unlocked", async () => {
    const { call, farm, progression } = setup({ unlock: [...ALL_NODES, "Watering"] });
    for (let i = 0; i < 20; i += 1) await call("move", "up"); // 4000 ticks = 10 s
    assert.equal(farm.itemCount("water"), 1);
    assert.equal(farm.itemCount("fertilizer"), 0);
    assert.equal(progression.isUnlocked("Fertilizer"), false);
  });
});
