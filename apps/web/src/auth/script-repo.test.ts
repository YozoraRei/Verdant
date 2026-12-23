import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { createScriptRepo, readDraft, writeDraft } from "./script-repo.ts";
import { bindSaveLifecycle, createScriptSync, recoverDraft, saveMessage } from "./script-sync.ts";

type Row = Record<string, unknown> & { id: string; name: string; revision: number };
const file = (id: string, patch: Partial<EditorFile> = {}): EditorFile =>
  ({ id, name: id, code: "", mode: "script", workspace: null, revision: 1, x: 0, y: 0, width: 680, height: 960, minimized: false, zIndex: 1, ...patch });
const row = (id: string, source = "", revision = 1): Row =>
  ({ id, name: id, source, revision, block_workspace: null, editor_mode: "script", x: 0, y: 0, width: 680, height: 960, minimized: false, z_index: 1 });

/** Just enough of the Supabase query builder to run the real repository. */
function fakeSupabase(...initial: Row[]) {
  const rows = new Map(initial.map(item => [item.id, item]));
  const writes: string[] = [];
  const net = { offline: false, loseReply: false, gate: Promise.resolve() };
  const client = {
    from: () => {
      const filters: [string, unknown][] = [];
      let op = "select";
      let values: Record<string, unknown> = {};
      const matching = () => [...rows.values()].filter(item => filters.every(([key, value]) => key === "user_id" || item[key] === value));
      const execute = async () => {
        await net.gate;
        if (net.offline) return { data: null, error: { message: "offline" } };
        if (op === "insert") {
          const next = { ...row(String(values.id)), ...values, revision: 1 } as Row;
          const clash = [...rows.values()].some(item => item.name === next.name) ? "player_scripts_unique_name"
            : rows.has(next.id) ? "player_scripts_pkey" : null;
          if (clash) return { data: null, error: { code: "23505", message: clash } };
          rows.set(next.id, next);
          writes.push(op);
          if (net.loseReply) { net.loseReply = false; return { data: null, error: { message: "reply lost" } }; }
          return { data: [next], error: null };
        }
        const found = matching();
        if (op === "update") found.forEach(item => { writes.push(op); rows.set(item.id, { ...item, ...values, revision: item.revision + 1 }); });
        if (op === "delete") found.forEach(item => { writes.push(op); rows.delete(item.id); });
        return { data: op === "update" ? matching() : found, error: null };
      };
      const one = async () => { const { data, error } = await execute(); return { data: data?.[0] ?? null, error }; };
      const query = {
        select: () => query,
        eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
        insert: (next: Record<string, unknown>) => { op = "insert"; values = next; return query; },
        update: (next: Record<string, unknown>) => { op = "update"; values = next; return query; },
        delete: () => { op = "delete"; return query; },
        single: one,
        maybeSingle: one,
        then: (resolve: (value: unknown) => unknown, reject?: (cause: unknown) => unknown) => execute().then(resolve, reject),
      };
      return query;
    },
  } as unknown as SupabaseClient;
  return { rows, writes, net, repo: createScriptRepo(client, "u") };
}
const memory = (broken = false) => {
  const data = new Map<string, string>();
  return () => ({
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { if (broken) throw new Error("QuotaExceededError"); data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  });
};
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

test("23505 with a newer stored revision writes nothing and keeps both versions", async () => {
  const fake = fakeSupabase(row("a", "newer", 3));
  let copy: EditorFile | null = null;
  const sync = createScriptSync(fake.repo, [], { onRemote: (_remote, value) => { copy = value; } });
  sync.push([file("a", { code: "stale", revision: undefined })]);
  assert.equal(await sync.flush(), true);
  assert.equal(fake.rows.get("a")!.source, "newer");
  assert.equal(fake.rows.get("a")!.revision, 3);
  assert.equal(fake.rows.get(copy!.id)!.source, "stale");
  assert.deepEqual(fake.writes, ["insert"]);                  // only the copy
});
test("an insert whose reply was lost continues without a duplicate, even after further typing", async () => {
  const fake = fakeSupabase();
  const sync = createScriptSync(fake.repo, []);
  fake.net.loseReply = true;
  sync.push([file("a", { code: "v1", revision: undefined })]);
  assert.equal(await sync.flush(), false);
  sync.push([file("a", { code: "v2", revision: undefined })]);
  assert.equal(await sync.flush(), true);
  assert.deepEqual([...fake.rows.values()].map(item => [item.id, item.source]), [["a", "v2"]]);
});
test("a confirmed delete removes the script, and a reload does not bring it back", async () => {
  const fake = fakeSupabase(row("a"), row("b"));
  const before = [file("a"), file("b")];
  const sync = createScriptSync(fake.repo, before);
  assert.equal(await sync.remove("a"), "removed");
  assert.deepEqual([...fake.rows.keys()], ["b"]);
  assert.equal(sync.dirty(), false);
  assert.deepEqual(recoverDraft(before, before, [file("b")]).map(item => item.id), ["b"]);
});
test("a delete that hits a revision conflict keeps the newer script", async () => {
  const fake = fakeSupabase(row("a", "from phone", 2));
  let shown: EditorFile | null = null;
  const sync = createScriptSync(fake.repo, [file("a")], { onRemote: remote => { shown = remote; } });
  assert.equal(await sync.remove("a"), "conflict");
  assert.equal(shown!.code, "from phone");
  await sync.flush();
  assert.equal(fake.rows.get("a")!.source, "from phone");
  assert.deepEqual(fake.writes, []);
});
test("a delete that cannot reach the database is not reported as done", async () => {
  const fake = fakeSupabase(row("a"));
  const sync = createScriptSync(fake.repo, [file("a")]);
  fake.net.offline = true;
  assert.equal(await sync.remove("a"), "failed");
  assert.ok(fake.rows.has("a"));
});
test("writeDraft reports a refused write, including blocked storage access", () => {
  assert.equal(writeDraft("u", [], [file("a")], memory()), true);
  assert.equal(writeDraft("u", [], [file("a")], memory(true)), false);
  assert.equal(writeDraft("u", [], [file("a")], () => { throw new Error("SecurityError"); }), false);
});
for (const event of ["visibilitychange", "pagehide", "beforeunload"]) {
  test(`${event} during a pending save: draft written, one request, not reported as saved`, async () => {
    const fake = fakeSupabase(row("a"));
    const storage = memory();
    const sync = createScriptSync(fake.repo, [file("a")], { onDraft: (base, files) => writeDraft("u", base, files, storage) });
    let release = () => {};
    fake.net.gate = new Promise<void>(resolve => { release = resolve; });
    sync.push([file("a", { code: "typed" })]);
    const page = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: "hidden" });
    const unbind = bindSaveLifecycle(page, doc, () => sync);
    const first = sync.flush();
    const leaving = new Event(event, { cancelable: true });
    (event === "visibilitychange" ? doc : page).dispatchEvent(leaving);
    assert.equal(leaving.defaultPrevented, event === "beforeunload");
    assert.equal(sync.flush(), first);
    assert.equal(sync.dirty(), true);
    assert.equal(readDraft("u", storage)!.files[0].code, "typed");
    release();
    await first;
    await settle();
    assert.deepEqual(fake.writes, ["update"]);
    assert.equal(readDraft("u", storage), null);
    unbind();
  });
}
for (const broken of [false, true]) {
  test(`database save fails and the draft ${broken ? "fails too" : "succeeds"}`, async () => {
    const fake = fakeSupabase(row("a"));
    const storage = memory(broken);
    let error: string | null = null;
    let draftSaved = true;
    const sync = createScriptSync(fake.repo, [file("a")], {
      onDraft: (base, files) => writeDraft("u", base, files, storage),
      onDraftState: saved => { draftSaved = saved; },
      onError: message => { error = message; },
    });
    fake.net.offline = true;
    sync.push([file("a", { code: "typed" })]);
    assert.equal(await sync.flush(), false);
    assert.equal(draftSaved, !broken);
    assert.match(saveMessage(error, draftSaved)!, broken ? /Not saved anywhere/ : /a draft is kept/);
    assert.equal(readDraft("u", storage)?.files[0].code, broken ? undefined : "typed");
    fake.net.offline = false;                                  // the edit is still in memory and saves on retry
    assert.equal(await sync.flush(), true);
    assert.equal(fake.rows.get("a")!.source, "typed");
  });
}
