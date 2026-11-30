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
    assert.throws(() => registry.register({ ...base, name: "paid_query", ticks: 2 }), /0 ticks/);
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

  it("ships exactly the implemented API set, with Python-facing constants", () => {
    const registry = createDefaultRegistry();
    assert.deepEqual([...registry.names()].sort(), [
      "can_harvest", "get_entity_type", "get_ground_type", "get_pos_x", "get_pos_y", "get_world_size",
      "harvest", "move", "num_items", "plant", "till",
    ]);
    const manifest = registry.pythonManifest();
    assert.deepEqual(manifest.constants, { North: "up", East: "right", South: "down", West: "left" });
    assert.deepEqual(manifest.namespaces.Entities, { Grass: "grass", Carrot: "carrot" });
    assert.deepEqual(manifest.namespaces.Grounds, { Grassland: "grassland", Soil: "soil" });
    assert.equal(manifest.namespaces.Items.WeirdSubstance, "weird-substance");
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
