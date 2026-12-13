import assert from "node:assert/strict";
import test from "node:test";
import { createSessionConfig } from "./session-config.ts";
import { INITIAL_UNLOCKED_NODES } from "../progression/progression-state.ts";
import { RESEARCH_NODES } from "../progression/research-tree.ts";

test("normal and unspecified sessions always use the limited Player Configuration", () => {
  for (const search of ["", "?", "?sandbox=0", "?sandbox=true", "?mode=dev"]) {
    const config = createSessionConfig(search);
    assert.equal(config.mode, "player");
    assert.deepEqual(config.initialInventory, { hay: 200 });
    assert.deepEqual(config.initiallyUnlocked, INITIAL_UNLOCKED_NODES);
  }
});

test("developer sandbox requires the explicit sandbox=1 query parameter", () => {
  const config = createSessionConfig("?sandbox=1");
  assert.equal(config.mode, "sandbox");
  assert.equal(config.initialInventory.hay, 20_000);
  assert.equal(config.initialInventory.wood, 20_000);
  assert.deepEqual(config.initiallyUnlocked, RESEARCH_NODES.map(node => node.id));
});

test("sandbox configuration does not mutate the player starting inventory", () => {
  createSessionConfig("?sandbox=1");
  assert.deepEqual(createSessionConfig("").initialInventory, { hay: 200 });
});
