import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { saveGuestScripts, scriptRepo } from "../auth/player-data.ts";
import { readDraft, writeDraft } from "../auth/script-repo.ts";
import { bindSaveLifecycle, createScriptSync, recoverDraft, saveMessage } from "../auth/script-sync.ts";
import { toEditor } from "../auth/script-rows.ts";

const browserStorage = () => window.localStorage;

/** Autosave for both guests (this browser) and accounts (database, with a local draft until confirmed). */
export function useScriptPersistence(files: EditorFile[], setFiles: Dispatch<SetStateAction<EditorFile[]>>, ready: boolean, guest: boolean, userId: string | null) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draftSaved, setDraftSaved] = useState(true);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);
  const sync = useRef<{ userId: string; engine: ReturnType<typeof createScriptSync> } | null>(null);
  const latest = useRef(files);
  latest.current = files;

  /** Call with the freshly loaded scripts; returns what the editor should show. */
  const openScripts = useCallback((loaded: EditorFile[]): EditorFile[] => {
    setSaveError(null);
    setDraftSaved(true);
    setDeleteNotice(null);
    if (guest || !userId) { sync.current = null; return loaded; }
    const draft = readDraft(userId, browserStorage);
    const engine = createScriptSync(scriptRepo(), loaded, {
      onDraft: (base, unsaved) => writeDraft(userId, base, unsaved, browserStorage),
      onDraftState: setDraftSaved,
      onError: setSaveError,
      onRenamed: (id, name) => setFiles(current => current.map(file => file.id === id ? { ...file, name } : file)),
      onRemote: (remote, copy) => setFiles(current => {
        const next = current.some(file => file.id === remote.id)
          ? current.map(file => file.id === remote.id ? toEditor(remote) : file)
          : [...current, toEditor(remote)];
        return copy ? [...next, copy] : next;
      }),
    });
    sync.current = { userId, engine };
    return (draft ? recoverDraft(draft.base, draft.files, loaded) : loaded).map(toEditor);
  }, [guest, userId, setFiles]);

  useEffect(() => {
    if (!ready) return;
    if (guest) {
      const save = () => { try { saveGuestScripts(latest.current); setSaveError(null); } catch { setSaveError("Browser storage is full or blocked."); } };
      const timer = window.setTimeout(save, 500);
      window.addEventListener("pagehide", save);
      return () => { window.clearTimeout(timer); window.removeEventListener("pagehide", save); };
    }
    const current = sync.current;
    if (!current || current.userId !== userId) return;
    current.engine.push(files);                       // the local draft is written before the debounce
    const timer = window.setTimeout(() => void current.engine.flush(), 900);
    return () => window.clearTimeout(timer);
  }, [files, ready, guest, userId]);

  useEffect(() => {
    if (!ready || guest) return;
    const engine = () => sync.current?.engine ?? null;
    const unbind = bindSaveLifecycle(window, document, engine);
    const retry = window.setInterval(() => { if (engine()?.dirty()) void engine()?.flush(); }, 5000);
    return () => { window.clearInterval(retry); unbind(); };
  }, [ready, guest]);

  useEffect(() => {
    if (!deleteNotice) return;
    const timer = window.setTimeout(() => setDeleteNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [deleteNotice]);

  /** True when the window may be closed: the database has confirmed the delete (guests have no database). */
  const removeScript = useCallback(async (id: string): Promise<boolean> => {
    setDeleteNotice(null);
    const current = sync.current;
    if (guest || !current) return true;
    const result = await current.engine.remove(id);
    if (sync.current !== current) return false;                // signed out or switched account meanwhile
    if (result === "conflict") setDeleteNotice("Not deleted: this script was changed elsewhere. The latest version is shown.");
    if (result === "failed") setDeleteNotice("Not deleted: the database did not confirm it. Try closing it again.");
    return result === "removed";
  }, [guest]);

  const saveStatus = guest ? (saveError && `Not saved: ${saveError}`) : saveMessage(saveError, draftSaved);
  return { saveStatus, deleteNotice, openScripts, removeScript };
}
