import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { readDraft, saveGuestScripts, scriptRepo, writeDraft } from "../auth/player-data.ts";
import { createScriptSync, recoverDraft } from "../auth/script-sync.ts";
import { toEditor } from "../auth/script-rows.ts";

/** Autosave for both guests (this browser) and accounts (database, with a local draft until confirmed). */
export function useScriptPersistence(files: EditorFile[], setFiles: Dispatch<SetStateAction<EditorFile[]>>, ready: boolean, guest: boolean, userId: string | null) {
  const [saveError, setSaveError] = useState<string | null>(null);
  const sync = useRef<{ userId: string; engine: ReturnType<typeof createScriptSync> } | null>(null);
  const latest = useRef(files);
  latest.current = files;

  /** Call with the freshly loaded scripts; returns what the editor should show. */
  const openScripts = useCallback((loaded: EditorFile[]): EditorFile[] => {
    setSaveError(null);
    if (guest || !userId) { sync.current = null; return loaded; }
    const draft = readDraft(userId);
    const engine = createScriptSync(scriptRepo(), loaded, {
      onDraft: (base, unsaved) => writeDraft(userId, base, unsaved),
      onError: setSaveError,
      onRenamed: (id, name) => setFiles(current => current.map(file => file.id === id ? { ...file, name } : file)),
      onConflict: (remote, copy) => setFiles(current => [...current.map(file => file.id === remote.id ? toEditor(remote) : file), copy]),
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
    const flush = () => { if (sync.current?.engine.dirty()) void sync.current.engine.flush(); };
    const leave = (event: BeforeUnloadEvent) => { if (sync.current?.engine.dirty()) { flush(); event.preventDefault(); } };
    const hide = () => { if (document.visibilityState === "hidden") flush(); };
    const retry = window.setInterval(flush, 5000);
    window.addEventListener("online", flush);
    window.addEventListener("beforeunload", leave);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.clearInterval(retry);
      window.removeEventListener("online", flush);
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [ready, guest]);

  return { saveError, openScripts };
}
