/**
 * Saves scripts without losing data: one save at a time, only changed fields are written, only scripts the player
 * closed are deleted, and content that changed somewhere else is never overwritten.
 */
import type { EditorFile } from "../components/CodeEditorWindow.tsx";

export type ScriptRepo = {
  /** Returns the new revision, or "name-taken" when another script already has this name. */
  insert(file: EditorFile): Promise<number | "name-taken">;
  /** Writes only `patch`. With `expected`, returns null if the row is no longer at that revision. */
  update(id: string, patch: Partial<EditorFile>, expected?: number): Promise<number | null | "name-taken">;
  fetch(id: string): Promise<EditorFile | null>;
  remove(id: string, expected?: number): Promise<void>;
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
  /** Unsaved work exists (or not): used for the local draft and the leave-page warning. */
  onDraft?: (base: EditorFile[], files: EditorFile[] | null) => void;
  /** The database holds different content for `id`; `copy` holds this session's version. */
  onConflict?: (remote: EditorFile, copy: EditorFile) => void;
  onRenamed?: (id: string, name: string) => void;
  onError?: (message: string | null) => void;
};

export function createScriptSync(repo: ScriptRepo, initial: readonly EditorFile[], events: SyncEvents = {}) {
  const base = new Map(initial.map(file => [file.id, file]));
  let latest: EditorFile[] = [...initial];
  let running: Promise<boolean> | null = null;

  const dirty = () => latest.length !== base.size || latest.some(file => {
    const old = base.get(file.id);
    return !old || Object.keys(changedFields(old, file)).length > 0;
  });
  const draft = () => events.onDraft?.([...base.values()], dirty() ? latest : null);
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
      const result = await repo.insert(file);
      if (result === "name-taken") return rename(id);
      base.set(id, { ...file, revision: result });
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
    base.set(id, remote);
    if (CONTENT.every(key => same(remote[key], file[key]))) return;   // e.g. our own write whose reply was lost
    const mine = latest.find(item => item.id === id) ?? file;
    const copy = conflictCopy(mine, latest);
    latest = [...latest.map(item => item.id === id ? remote : item), copy];
    events.onConflict?.(remote, copy);
  }

  async function run(): Promise<boolean> {
    try {
      for (let pass = 0; dirty() && pass < 20; pass++) {
        const ids = new Set(latest.map(file => file.id));
        // Deletes go first so that a new script can reuse the name.
        for (const [id, old] of [...base]) {
          if (ids.has(id)) continue;
          await repo.remove(id, old.revision);
          base.delete(id);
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
    /** Save now. Concurrent callers share the running save, which also picks up newer pushes. */
    flush(): Promise<boolean> {
      running ??= run().finally(() => { running = null; });
      return running;
    },
  };
}
