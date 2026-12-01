import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ENTITY_DEFINITIONS, ENTITY_IDS, GROUND_IDS, PASSIVE_INCOME } from "./farm-entities.ts";
import { ITEM_IDS, ITEM_UNLOCK_NODES } from "./items.ts";
import { tfwrName } from "./naming.ts";
import { RESEARCH_NODES } from "../progression/research-tree.ts";

describe("entity models match the TFWR wiki", () => {
  it("has exactly TFWR's Entities, Grounds and Items", () => {
    assert.deepEqual(ENTITY_IDS.map(tfwrName).sort(), ["Apple", "Bush", "Cactus", "Carrot", "Dead_Pumpkin", "Dinosaur", "Grass", "Hedge", "Pumpkin", "Sunflower", "Treasure", "Tree"]);
    assert.deepEqual(GROUND_IDS.map(tfwrName), ["Grassland", "Soil"]);
    assert.deepEqual(ITEM_IDS.map(tfwrName).sort(), ["Bone", "Cactus", "Carrot", "Fertilizer", "Gold", "Hay", "Power", "Pumpkin", "Water", "Weird_Substance", "Wood"]);
  });

  it("growth ranges are the wiki's (seconds)", () => {
    const range = (id: keyof typeof ENTITY_DEFINITIONS) => ENTITY_DEFINITIONS[id].growth && [ENTITY_DEFINITIONS[id].growth!.minSeconds, ENTITY_DEFINITIONS[id].growth!.maxSeconds];
    assert.deepEqual(range("grass"), [0.5, 0.5]);
    assert.deepEqual(range("bush"), [3.2, 4.8]);
    assert.deepEqual(range("carrot"), [4.8, 7.2]);
    assert.deepEqual(range("tree"), [5.6, 8.4]);
    assert.deepEqual(range("pumpkin"), [0.2, 3.8]);
    assert.deepEqual(range("cactus"), [1, 1]);
    assert.deepEqual(range("sunflower"), [5.6, 8.4]);
    for (const id of ["dead-pumpkin", "hedge", "treasure", "apple", "dinosaur"] as const) assert.equal(range(id), null, id);
  });

  it("planting costs are the wiki's code-derived table", () => {
    const cost = Object.fromEntries(ENTITY_IDS.map(id => [tfwrName(id), ENTITY_DEFINITIONS[id].plantCost]));
    assert.deepEqual(cost.Apple, { cactus: 64 });
    assert.deepEqual(cost.Cactus, { pumpkin: 64 });
    assert.deepEqual(cost.Carrot, { hay: 512, wood: 512 });
    assert.deepEqual(cost.Pumpkin, { carrot: 512 });
    assert.deepEqual(cost.Sunflower, { carrot: 1 });
    assert.deepEqual(cost.Hedge, { "weird-substance": 32 });
    for (const name of ["Bush", "Tree", "Grass", "Dead_Pumpkin", "Dinosaur"]) assert.deepEqual(cost[name], {}, name);
  });

  it("ground rules: carrot, pumpkin, sunflower and cactus need soil, grass needs grassland, bush and tree take either", () => {
    for (const id of ["carrot", "pumpkin", "sunflower", "cactus"] as const) assert.deepEqual(ENTITY_DEFINITIONS[id].grounds, ["soil"], id);
    assert.deepEqual(ENTITY_DEFINITIONS.grass.grounds, ["grassland"]);
    for (const id of ["bush", "tree"] as const) assert.deepEqual(ENTITY_DEFINITIONS[id].grounds, ["grassland", "soil"], id);
  });

  it("a tree drops 5 wood; behaviours differ per entity instead of one shared lifecycle", () => {
    assert.equal(ENTITY_DEFINITIONS.tree.baseYield, 5);
    assert.equal(ENTITY_DEFINITIONS.tree.harvestItem, "wood");
    assert.equal(ENTITY_DEFINITIONS["dead-pumpkin"].behavior, "remains");
    assert.equal(new Set(ENTITY_IDS.map(id => ENTITY_DEFINITIONS[id].behavior)).size, 8);
  });

  it("only real plants are plantable, and every unlock node exists in the research tree", () => {
    const nodes = new Set(RESEARCH_NODES.map(node => node.id));
    for (const id of ENTITY_IDS) {
      const definition = ENTITY_DEFINITIONS[id];
      assert.equal(definition.id, id);
      if (definition.unlockNode) assert.ok(nodes.has(definition.unlockNode), `${id}: ${definition.unlockNode}`);
    }
    for (const node of Object.values(ITEM_UNLOCK_NODES)) if (node) assert.ok(nodes.has(node), node);
    for (const income of PASSIVE_INCOME) assert.ok(nodes.has(income.unlockNode), income.unlockNode);
    assert.deepEqual(ENTITY_IDS.filter(id => ENTITY_DEFINITIONS[id].plantable).sort(), ["bush", "cactus", "carrot", "grass", "pumpkin", "sunflower", "tree"]);
  });
});
