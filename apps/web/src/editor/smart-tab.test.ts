import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSmartTab } from "./smart-tab.ts";

function harness(options: { active: boolean; acceptResult?: boolean }) {
  const calls: string[] = [];
  const tab = createSmartTab<string>({
    completionActive: () => options.active,
    acceptCompletion: () => { calls.push("accept"); return options.acceptResult ?? true; },
    indentMore: () => { calls.push("indentMore"); return true; },
    indentLess: () => { calls.push("indentLess"); return true; },
  });
  return { tab, calls };
}

describe("smart Tab", () => {
  it("accepts the suggestion (and does not indent) while autocomplete is open", () => {
    const { tab, calls } = harness({ active: true });
    assert.equal(tab.run("view"), true);
    assert.deepEqual(calls, ["accept"]);
  });

  it("indents when autocomplete is closed or has no suggestion", () => {
    const { tab, calls } = harness({ active: false });
    tab.run("view");
    assert.deepEqual(calls, ["indentMore"]);
  });

  it("falls back to indenting if accepting fails", () => {
    const { tab, calls } = harness({ active: true, acceptResult: false });
    tab.run("view");
    assert.deepEqual(calls, ["accept", "indentMore"]);
  });

  it("Shift+Tab always dedents, even with autocomplete open", () => {
    const { tab, calls } = harness({ active: true });
    tab.shift("view");
    assert.deepEqual(calls, ["indentLess"]);
  });

  it("is bound to the Tab key", () => {
    assert.equal(harness({ active: false }).tab.key, "Tab");
  });
});
