import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INITIAL_UNLOCKED_NODES, ProgressionState } from "./progression-state.ts";
import { LANGUAGE_LESSON_NODE_IDS, RESEARCH_EDGES, RESEARCH_NODES, RESEARCH_ROOT_ID } from "./research-tree.ts";

describe("research tree data", () => {
  it("has unique ids and one root, and every edge refers to real nodes", () => {
    const ids = RESEARCH_NODES.map(node => node.id);
    assert.equal(new Set(ids).size, ids.length);
    const children = new Set(RESEARCH_EDGES.map(([, child]) => child));
    assert.equal(children.size, RESEARCH_EDGES.length, "each node has at most one parent");
    assert.deepEqual(ids.filter(id => !children.has(id)), [RESEARCH_ROOT_ID]);
    for (const [parent, child] of RESEARCH_EDGES) assert.ok(ids.includes(parent) && ids.includes(child));
  });
});

describe("language nodes never gate Python", () => {
  it("do not claim to unlock syntax and say that the feature is always available", () => {
    for (const id of LANGUAGE_LESSON_NODE_IDS) {
      const node = RESEARCH_NODES.find(candidate => candidate.id === id)!;
      assert.doesNotMatch(node.description, /^Unlocks\b|^Get access|^Allows access|^Define your own|^Use lists|^Assign values/i, id);
      assert.match(node.description, /always available|disabled in Verdant|Starting point/, id);
    }
  });
});

describe("ProgressionState", () => {
  it("starts with the movement nodes only", () => {
    const progression = new ProgressionState();
    assert.deepEqual([...progression.getSnapshot().unlocked].sort(), [...INITIAL_UNLOCKED_NODES].sort());
    assert.equal(progression.isUnlocked("Expand"), true);
    assert.equal(progression.isUnlocked("Grass"), false);
  });

  it("reports unlocked / available / locked from the tree", () => {
    const progression = new ProgressionState();
    assert.equal(progression.status("Loops"), "unlocked");
    assert.equal(progression.status("Grass"), "available");
    assert.equal(progression.status("Carrots"), "locked", "Carrots needs Plant first");
  });

  it("unlocks a node whose parent is unlocked, publishes a new snapshot, and is idempotent", () => {
    const progression = new ProgressionState();
    let notifications = 0;
    progression.subscribe(() => { notifications += 1; });
    const before = progression.getSnapshot();
    assert.deepEqual(progression.unlock("Grass"), { ok: true, alreadyUnlocked: false });
    assert.equal(progression.isUnlocked("Grass"), true);
    assert.notEqual(progression.getSnapshot(), before);
    assert.equal(before.unlocked.has("Grass"), false, "old snapshots are not mutated");
    assert.deepEqual(progression.unlock("Grass"), { ok: true, alreadyUnlocked: true });
    assert.equal(notifications, 1);
  });

  it("refuses to skip ahead in the tree and unknown nodes", () => {
    const progression = new ProgressionState();
    const skipped = progression.unlock("Carrots");
    assert.equal(skipped.ok, false);
    assert.equal(skipped.ok === false && skipped.reason, "parent-locked");
    assert.equal(progression.isUnlocked("Carrots"), false);
    const unknown = progression.unlock("Nope");
    assert.equal(unknown.ok === false && unknown.reason, "unknown-node");
    assert.throws(() => new ProgressionState(["Nope"]), RangeError);
  });
});
