/**
 * Saves scripts without losing data: one save at a time, only changed fields are written, only scripts the player
 * closed are deleted, and content that changed somewhere else is never overwritten.
 */
import type { EditorFile } from "../components/CodeEditorWindow.tsx";

export type ScriptRepo = {
  /** Returns the new revision, "name-taken", or the stored row when this id already exists (nothing is written). */
  insert(file: EditorFile): Promise<number | "name-taken" | EditorFile>;
  /** Writes only `patch`. With `expected`, returns null if the row is no longer at that revision. */
  update(id: string, patch: Partial<EditorFile>, expected?: number): Promise<number | null | "name-taken">;
  fetch(id: string): Promise<EditorFile | null>;
  /** "removed" only when the row is confirmed gone; the stored row when it is no longer at `expected`. */
  remove(id: string, expected?: number): Promise<"removed" | EditorFile>;
};

const CONTENT = ["name", "code", "mode", "workspace"] as const;
const LAYOUT = ["x", "y", "width", "height", "minimized", "zIndex"] as const;
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a);
  // jsonb does not preserve key order, so compare by key.
  return keys.length === Object.keys(b).length && keys.every(key => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
};

export function changedFields(base: EditorFile, next: EditorFile): Partial<EditorFile> {
  return Object.fromEntries([...CONTENT, ...LAYOUT].filter(key => !same(base[key], next[key])).map(key => [key, next[key]]));
}
const sameContent = (a: EditorFile, b: EditorFile) => CONTENT.every(key => same(a[key], b[key]));
const touchesContent = (patch: Partial<EditorFile>) => CONTENT.some(key => key in patch);

export function freeName(name: string, files: readonly EditorFile[]): string {
  const taken = new Set(files.map(file => file.name));
  let next = `${name}_copy`;
  for (let n = 2; taken.has(next); n++) next = `${name}_copy${n}`;
  return next;
}
export const conflictCopy = (local: EditorFile, files: readonly EditorFile[]): EditorFile => ({
  ...local, id: `${local.id}-copy-${Date.now().toString(36)}`, name: freeName(local.name, files), revision: undefined,
  x: local.x + 40, y: local.y + 40,
});

/** Three-way merge of unsaved local work (`base` → `local`) with what the database holds now. */
export function recoverDraft(base: readonly EditorFile[], local: readonly EditorFile[], server: readonly EditorFile[]): EditorFile[] {
  const before = new Map(base.map(file => [file.id, file]));
  const mine = new Map(local.map(file => [file.id, file]));
  const result: EditorFile[] = [];
  for (const remote of server) {
    const old = before.get(remote.id), draft = mine.get(remote.id);
    if (!draft) {
      // Closed here but not yet deleted: honour it only if nobody else changed it.
      if (!old || old.revision !== remote.revision) result.push(remote);
      continue;
    }
    const patch = old ? changedFields(old, draft) : changedFields(remote, draft);
    const clash = touchesContent(patch) && old?.revision !== remote.revision && CONTENT.some(key => !same(draft[key], remote[key]));
    if (clash) result.push(remote, conflictCopy(draft, [...server, ...local]));
    else result.push({ ...remote, ...patch });
  }
  const remoteIds = new Set(server.map(file => file.id));
  for (const draft of local) {
    const old = before.get(draft.id);
    if (!remoteIds.has(draft.id) && (!old || Object.keys(changedFields(old, draft)).length)) result.push({ ...draft, revision: undefined });
  }
  return result;
}

export type SyncEvents = {
  /** Store (or, with null, clear) the local draft. Return false when that failed. */
  onDraft?: (base: EditorFile[], files: EditorFile[] | null) => boolean | void;
  /** False while there is unsaved work that the local draft does not hold. */
  onDraftState?: (saved: boolean) => void;
  /** The stored script replaces this session's one; `copy` holds this session's edits, if it had any. */
  onRemote?: (remote: EditorFile, copy: EditorFile | null) => void;
  onRenamed?: (id: string, name: string) => void;
  onError?: (message: string | null) => void;
};
export type RemoveResult = "removed" | "conflict" | "failed";

/** What to tell the player, or null when nothing is wrong. Never claims a draft that was not written. */
export function saveMessage(error: string | null, draftSaved: boolean): string | null {
  if (!draftSaved) return error
    ? `Not saved anywhere: ${error} The browser draft also failed. Keep this tab open.`
    : "The browser draft could not be saved. Keep this tab open until your changes reach your account.";
  return error ? `Not saved to your account: ${error} Retrying; a draft is kept in this browser.` : null;
}

/** Try to save when the page may be going away. The request may never finish; the draft is what survives. */
export function bindSaveLifecycle(
  page: EventTarget,
  doc: EventTarget & { readonly visibilityState: string },
  engine: () => { dirty(): boolean; persistDraft(): void; flush(): Promise<boolean> } | null,
): () => void {
  const save = () => {
    const current = engine();
    if (!current?.dirty()) return;
    current.persistDraft();                                  // synchronous, so it happens before the page is gone
    void current.flush();                                    // overlapping events share one save
  };
  const leave = (event: Event) => { if (engine()?.dirty()) { save(); event.preventDefault(); } };
  const hide = () => { if (doc.visibilityState === "hidden") save(); };
  page.addEventListener("beforeunload", leave);
  page.addEventListener("pagehide", save);
  page.addEventListener("online", save);
  doc.addEventListener("visibilitychange", hide);
  return () => {
    page.removeEventListener("beforeunload", leave);
    page.removeEventListener("pagehide", save);
    page.removeEventListener("online", save);
    doc.removeEventListener("visibilitychange", hide);
  };
}

export function createScriptSync(repo: ScriptRepo, initial: readonly EditorFile[], events: SyncEvents = {}) {
  const base = new Map(initial.map(file => [file.id, file]));
  let latest: EditorFile[] = [...initial];
  let running: Promise<boolean> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  /** Versions sent by inserts whose outcome may be unknown. */
  const sent = new Map<string, EditorFile[]>();

  const dirty = () => latest.length !== base.size || latest.some(file => {
    const old = base.get(file.id);
    return !old || Object.keys(changedFields(old, file)).length > 0;
  });
  const draft = () => {
    const unsaved = dirty();
    const stored = events.onDraft?.([...base.values()], unsaved ? latest : null);
    events.onDraftState?.(!unsaved || stored !== false);
  };
  /** Saves and deletes run strictly one after another. */
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };
  /** Our own insert, not edited since: safe to continue from. */
  const isOurInsert = (row: EditorFile) => row.revision === 1 && !!sent.get(row.id)?.some(file => sameContent(file, row));

  /** Take the stored row, keeping this session's edits as a separate copy. */
  function adopt(remote: EditorFile, old?: EditorFile) {
    const mine = latest.find(item => item.id === remote.id);
    base.set(remote.id, remote);
    if (mine && sameContent(mine, remote)) return;
    const copy = mine && !(old && sameContent(mine, old)) ? conflictCopy(mine, latest) : null;
    latest = mine ? latest.map(item => item.id === remote.id ? remote : item) : [...latest, remote];
    if (copy) latest = [...latest, copy];
    events.onRemote?.(remote, copy);
  }
  const rename = (id: string) => {
    const file = latest.find(item => item.id === id);
    if (!file) return;
    const name = freeName(file.name, latest);
    latest = latest.map(item => item.id === id ? { ...item, name } : item);
    events.onRenamed?.(id, name);
  };

  async function saveOne(id: string) {
    const file = latest.find(item => item.id === id);
    if (!file) return;
    const old = base.get(id);
    if (!old) {
      sent.set(id, [...(sent.get(id) ?? []), file]);
      const result = await repo.insert(file);
      if (result === "name-taken") return rename(id);
      if (typeof result === "number") base.set(id, { ...file, revision: result });
      // The next pass writes whatever still differs, against this revision.
      else if (sameContent(result, file) || isOurInsert(result)) base.set(id, result);
      else adopt(result);
      sent.delete(id);
      return;
    }
    const patch = changedFields(old, file);
    if (!Object.keys(patch).length) return;
    const result = await repo.update(id, patch, touchesContent(patch) ? old.revision : undefined);
    if (result === "name-taken") return rename(id);
    if (result !== null) {
      base.set(id, { ...file, revision: result });
      return;
    }
    const remote = await repo.fetch(id);
    if (!remote) { base.delete(id); return; }                 // deleted elsewhere: the next pass inserts it again
    adopt(remote);                                             // our own write whose reply was lost makes no copy
  }

  async function removeNow(id: string): Promise<"removed" | "conflict"> {
    let old = base.get(id);
    if (!old && sent.has(id)) {
      const row = await repo.fetch(id);
      if (row && isOurInsert(row)) old = row;
    }
    if (old) {
      const result = await repo.remove(id, old.revision);
      if (result !== "removed") { adopt(result, old); return "conflict"; }
    }
    base.delete(id);
    sent.delete(id);
    latest = latest.filter(file => file.id !== id);
    return "removed";
  }

  async function run(): Promise<boolean> {
    try {
      for (let pass = 0; dirty() && pass < 20; pass++) {
        const ids = new Set(latest.map(file => file.id));
        // Deletes go first so that a new script can reuse the name.
        for (const [id, old] of [...base]) {
          if (ids.has(id)) continue;
          // Only reached by drafts from before deletes were confirmed first.
          const result = await repo.remove(id, old.revision);
          if (result === "removed") base.delete(id);
          else adopt(result, old);
        }
        for (const id of latest.map(file => file.id)) await saveOne(id);
        draft();
      }
      events.onError?.(null);
      return !dirty();
    } catch (error) {
      draft();
      events.onError?.(error instanceof Error ? error.message : "Could not save scripts.");
      return false;
    }
  }

  return {
    dirty,
    /** Record the newest editor state. Cheap and synchronous; call on every change. */
    push(files: readonly EditorFile[]) { latest = [...files]; draft(); },
    /** Write the draft again without changing the editor state. */
    persistDraft: draft,
    /** Save now. Concurrent callers share the running save, which also picks up newer pushes. */
    flush(): Promise<boolean> {
      running ??= enqueue(run).finally(() => { running = null; });
      return running;
    },
    /** Delete one script. Keep showing it unless this resolves to "removed". */
    remove(id: string): Promise<RemoveResult> {
      return enqueue<RemoveResult>(async () => {
        try {
          const result = await removeNow(id);
          draft();
          return result;
        } catch { return "failed"; }
      });
    },
  };
}
