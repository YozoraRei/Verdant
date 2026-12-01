import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RESEARCH_NODES } from "../progression/research-tree.ts";
import { createDefaultRegistry } from "./definitions.ts";
import { GameApiRegistry } from "./registry.ts";
import type { GameApiDefinition } from "./api-types.ts";

const noop: GameApiDefinition["handler"] = () => ({ value: null });
const base: GameApiDefinition = {
  name: "wave", group: "core", kind: "query", summary: "Wave.", params: [], returns: "None",
  unlock: { kind: "always" }, ticks: 0, handler: noop,
};

describe("GameApiRegistry", () => {
  it("rejects duplicate names, invalid identifiers and inconsistent costs", () => {
    const registry = new GameApiRegistry().register(base);
    assert.throws(() => registry.register(base), /already registered/);
    assert.throws(() => registry.register({ ...base, name: "not valid" }), /valid Python identifier/);
    assert.throws(() => registry.register({ ...base, name: "class" }), /valid Python identifier/);
    assert.throws(() => registry.register({ ...base, name: "free_action", kind: "action", ticks: 0 }), /at least 1 tick/);
    registry.register({ ...base, name: "paid_query", ticks: 1 }); // TFWR queries cost 1 tick
    assert.throws(() => registry.register({ ...base, name: "bad_order", params: [{ name: "a", type: "item", description: "", optional: true }, { name: "b", type: "item", description: "" }] }), /cannot follow an optional/);
    assert.throws(() => registry.registerConstant("wave", "x"), /already registered/);
  });

  it("lets a new API be added without touching the runtime: it appears in the manifest and descriptors", () => {
    const registry = createDefaultRegistry().register({ ...base, name: "wave_hello", summary: "Say hello." });
    assert.ok(registry.pythonManifest().apis.some(api => api.name === "wave_hello"));
    assert.ok(registry.describe(() => true).some(api => api.name === "wave_hello"));
  });

  it("only references research nodes that exist in the research tree", () => {
    const nodeIds = new Set(RESEARCH_NODES.map(node => node.id));
    for (const node of createDefaultRegistry().referencedResearchNodes()) assert.ok(nodeIds.has(node), `unknown research node ${node}`);
  });

  it("ships exactly the verified TFWR API set that Verdant simulates, with TFWR constant names", () => {
    const registry = createDefaultRegistry();
    assert.deepEqual([...registry.names()].sort(), [
      "can_harvest", "can_move", "get_cost", "get_entity_type", "get_ground_type", "get_pos_x", "get_pos_y", "get_tick_count",
      "get_time", "get_water", "get_world_size", "harvest", "measure", "move", "num_items", "num_unlocked", "plant", "swap",
      "till", "use_item",
    ]);
    const manifest = registry.pythonManifest();
    assert.deepEqual(manifest.constants, { North: "up", East: "right", South: "down", West: "left" });
    assert.deepEqual(Object.keys(manifest.namespaces.Entities).sort(), [
      "Apple", "Bush", "Cactus", "Carrot", "Dead_Pumpkin", "Dinosaur", "Grass", "Hedge", "Pumpkin", "Sunflower", "Treasure", "Tree",
    ]);
    assert.deepEqual(manifest.namespaces.Grounds, { Grassland: "grassland", Soil: "soil" });
    assert.deepEqual(Object.keys(manifest.namespaces.Items).sort(), [
      "Bone", "Cactus", "Carrot", "Fertilizer", "Gold", "Hay", "Power", "Pumpkin", "Water", "Weird_Substance", "Wood",
    ]);
    assert.equal(manifest.namespaces.Unlocks.Auto_Unlock, "Auto_Unlock");
  });

  it("describes optional parameters like TFWR (use_item(item, n=1), measure(direction=None))", () => {
    const registry = createDefaultRegistry();
    const names = Object.fromEntries(registry.describe(() => true).map(api => [api.name, api.signature]));
    assert.equal(names.use_item, "use_item(item, n=1)");
    assert.equal(names.measure, "measure(direction=None)");
    const manifest = registry.pythonManifest();
    assert.equal(manifest.apis.find(api => api.name === "use_item")!.minArgs, 1);
    assert.equal(manifest.apis.find(api => api.name === "move")!.minArgs, 1);
  });

  it("uses TFWR tick costs: 200 for actions, 1 for queries, 0 for the free timing queries", () => {
    const ticks = Object.fromEntries(createDefaultRegistry().list().map(api => [api.name, api.ticks]));
    for (const name of ["move", "harvest", "plant", "till", "use_item", "swap"]) assert.equal(ticks[name], 200, name);
    for (const name of ["can_harvest", "can_move", "get_entity_type", "get_ground_type", "get_pos_x", "get_pos_y", "get_world_size", "get_water", "measure", "num_items", "num_unlocked", "get_cost"]) assert.equal(ticks[name], 1, name);
    assert.equal(ticks.get_tick_count, 0);
    assert.equal(ticks.get_time, 0);
  });

  it("describes locked APIs with an actionable hint", () => {
    const descriptors = createDefaultRegistry().describe(condition => condition.kind === "always");
    const harvest = descriptors.find(api => api.name === "harvest")!;
    assert.equal(harvest.unlocked, false);
    assert.equal(harvest.unlockHint, 'Research "Grass" to unlock harvest().');
    assert.equal(harvest.signature, "harvest()");
    assert.equal(descriptors.find(api => api.name === "plant")!.signature, "plant(entity)");
  });
});
