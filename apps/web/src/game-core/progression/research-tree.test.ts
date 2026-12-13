import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultRegistry } from "../api/definitions.ts";
import { RESEARCH_EDGES, RESEARCH_NODES, RESEARCH_ROOT_ID } from "./research-tree.ts";

test("research graph is connected, acyclic and has exactly one root", () => {
  const ids = new Set(RESEARCH_NODES.map(node => node.id));
  assert.equal(ids.size, RESEARCH_NODES.length);
  const parents = new Map<string, string>();
  const children = new Map<string, string[]>();

  for (const [parent, child] of RESEARCH_EDGES) {
    assert.ok(ids.has(parent), `Unknown research parent: ${parent}`);
    assert.ok(ids.has(child), `Unknown research child: ${child}`);
    assert.equal(parents.has(child), false, `Research node has multiple parents: ${child}`);
    parents.set(child, parent);
    children.set(parent, [...(children.get(parent) ?? []), child]);
  }

  const roots = RESEARCH_NODES.filter(node => !parents.has(node.id));
  assert.deepEqual(roots.map(node => node.id), [RESEARCH_ROOT_ID]);

  const visited = new Set<string>();
  const visit = (id: string) => {
    assert.equal(visited.has(id), false, `Research cycle at ${id}`);
    visited.add(id);
    for (const child of children.get(id) ?? []) visit(child);
  };
  visit(RESEARCH_ROOT_ID);
  assert.equal(visited.size, RESEARCH_NODES.length);
});

test("every active Game API research gate references a real research node", () => {
  const ids = new Set(RESEARCH_NODES.map(node => node.id));
  const missing = createDefaultRegistry().referencedResearchNodes().filter(id => !ids.has(id));
  assert.deepEqual(missing, []);
});

test("unsupported placeholder research nodes are not exposed in the active tree", () => {
  const ids = new Set(RESEARCH_NODES.map(node => node.id));
  for (const id of ["Debug_2", "Simulation", "Dinosaurs", "Leaderboard", "Polyculture", "Auto_Unlock"]) {
    assert.equal(ids.has(id), false, `${id} should remain future scope until implemented`);
  }
});
