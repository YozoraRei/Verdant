import assert from "node:assert/strict";
import test from "node:test";
import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { createScriptSync, recoverDraft, type ScriptRepo } from "./script-sync.ts";
import { toRow } from "./script-rows.ts";

const file = (id: string, patch: Partial<EditorFile> = {}): EditorFile =>
  ({ id, name: id, code: "", mode: "script", workspace: null, revision: 1, x: 0, y: 0, width: 680, height: 960, minimized: false, zIndex: 1, ...patch });

function fakeDb(...rows: EditorFile[]) {
  const db = new Map(rows.map(row => [row.id, { ...row }]));
  const log: Partial<EditorFile>[] = [];
  let offline = false, active = 0, maxActive = 0;
  const io = async () => {
    maxActive = Math.max(maxActive, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    if (offline) throw new Error("offline");
  };
  const repo: ScriptRepo = {
    async insert(next) { await io(); db.set(next.id, { ...next, revision: 1 }); return 1; },
    async update(id, patch, expected) {
      await io();
      const row = db.get(id);
      if (!row || (expected !== undefined && row.revision !== expected)) return null;
      log.push(patch);
      const revision = row.revision! + (["name", "code", "mode", "workspace"].some(key => key in patch) ? 1 : 0);
      db.set(id, { ...row, ...patch, revision });
      return revision;
    },
    async fetch(id) { await io(); return db.get(id) ?? null; },
    async remove(id, expected) {
      await io();
      const row = db.get(id);
      if (row && row.revision !== expected) return row;
      db.delete(id);
      return "removed";
    },
  };
  return { db, repo, log, setOffline: (value: boolean) => { offline = value; }, maxActive: () => maxActive };
}

test("only changed columns are written", async () => {
  const { repo, log, db } = fakeDb(file("a", { code: "keep", workspace: { version: 1, blocks: [], syncedScript: "", syncedPython: "" } }));
  const sync = createScriptSync(repo, [...db.values()]);
  sync.push([{ ...db.get("a")!, x: 10 }]);
  await sync.flush();
  assert.deepEqual(log, [{ x: 10 }]);
  assert.deepEqual(toRow(log[0]), { x: 10 });
});
test("a stale session neither deletes another device's script nor its edits", async () => {
  const { repo, db } = fakeDb(file("a"));
  const sync = createScriptSync(repo, [file("a")]);
  db.set("b", file("b"));
  db.set("a", file("a", { code: "from phone", revision: 2 }));
  let copy: EditorFile | undefined;
  const other = createScriptSync(repo, [file("a")], { onRemote: (_remote, value) => { copy = value ?? undefined; } });
  sync.push([file("a", { x: 5 })]);
  await sync.flush();
  assert.equal(db.get("a")!.code, "from phone");
  assert.ok(db.has("b"));
  other.push([file("a", { code: "from laptop" })]);
  await other.flush();
  assert.equal(db.get("a")!.code, "from phone");
  assert.equal(db.get(copy!.id)!.code, "from laptop");
});
test("saves never overlap and the newest edit wins", async () => {
  const { repo, db, maxActive } = fakeDb(file("a"));
  const sync = createScriptSync(repo, [file("a")]);
  sync.push([file("a", { code: "1" })]);
  const first = sync.flush();
  sync.push([file("a", { code: "2" })]);
  await Promise.all([first, sync.flush()]);
  assert.equal(db.get("a")!.code, "2");
  assert.equal(maxActive(), 1);
});
test("a failed save keeps a draft that is restored after reload", async () => {
  const fake = fakeDb(file("a"));
  let draft: { base: EditorFile[]; files: EditorFile[] } | null = null;
  let error: string | null = null;
  const sync = createScriptSync(fake.repo, [file("a")], {
    onDraft: (base, files) => { draft = files && { base, files }; },
    onError: message => { error = message; },
  });
  fake.setOffline(true);
  sync.push([file("a", { code: "unsent" }), file("new", { revision: undefined })]);
  assert.equal(await sync.flush(), false);
  assert.equal(error, "offline");
  const saved = draft! as { base: EditorFile[]; files: EditorFile[] };
  const restored = recoverDraft(saved.base, saved.files, [...fake.db.values()]);
  assert.deepEqual(restored.map(item => [item.id, item.code]), [["a", "unsent"], ["new", ""]]);
  fake.setOffline(false);
  assert.equal(await sync.flush(), true);
  assert.equal(fake.db.get("a")!.code, "unsent");
});
test("recovery keeps both versions when the server also changed", () => {
  const result = recoverDraft([file("a")], [file("a", { code: "local" })], [file("a", { code: "remote", revision: 2 })]);
  assert.deepEqual(result.map(item => item.code), ["remote", "local"]);
});
test("closing a script deletes only that script", async () => {
  const { repo, db } = fakeDb(file("a"), file("b"));
  const sync = createScriptSync(repo, [file("a"), file("b")]);
  sync.push([file("b")]);
  await sync.flush();
  assert.deepEqual([...db.keys()], ["b"]);
});
