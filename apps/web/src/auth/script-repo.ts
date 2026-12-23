/**
 * Database and browser-draft access for scripts. The client and the storage are passed in so both can be tested
 * without a browser or a Supabase project.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { fromRow, toRow, SCRIPT_COLUMNS, type ScriptRow } from "./script-rows.ts";
import type { ScriptRepo } from "./script-sync.ts";

const failed = (error: { message: string }) => new Error(`Could not save scripts: ${error.message}`);
const nameTaken = (error: { code?: string; message: string }) => error.code === "23505" && error.message.includes("player_scripts_unique_name");

/** The repository is bound to one account, so a save that outlives a sign-out cannot write into another one. */
export function createScriptRepo(client: SupabaseClient, userId: string): ScriptRepo {
  const table = () => client.from("player_scripts");
  const fetch = async (id: string) => {
    const { data, error } = await table().select(SCRIPT_COLUMNS).eq("user_id", userId).eq("id", id).maybeSingle();
    if (error) throw failed(error);
    return data ? fromRow(data as unknown as ScriptRow) : null;
  };
  return {
    fetch,
    async insert(file) {
      const { data, error } = await table().insert({ ...toRow(file), user_id: userId, id: file.id }).select("revision").single();
      if (!error) return Number(data.revision);
      if (error.code !== "23505") throw failed(error);
      // Never update here. A retried insert can also report the name constraint first, so look for the id in both cases
      // and let the sync engine compare the stored row with what it sent.
      const existing = await fetch(file.id);
      if (existing) return existing;
      if (nameTaken(error)) return "name-taken";
      throw failed(error);
    },
    async update(id, patch, expected) {
      let query = table().update(toRow(patch)).eq("user_id", userId).eq("id", id);
      if (expected !== undefined) query = query.eq("revision", expected);
      const { data, error } = await query.select("revision").maybeSingle();
      if (error) { if (nameTaken(error)) return "name-taken"; throw failed(error); }
      return data ? Number(data.revision) : null;
    },
    async remove(id, expected) {
      let query = table().delete().eq("user_id", userId).eq("id", id);
      if (expected !== undefined) query = query.eq("revision", expected);
      const { data, error } = await query.select("id");
      if (error) throw new Error(`Could not delete the script: ${error.message}`);
      if (data?.length) return "removed";
      const existing = await fetch(id);
      if (!existing) return "removed";                       // already gone
      if (expected !== undefined && existing.revision !== expected) return existing;
      throw new Error("The database did not delete the script.");
    },
  };
}

export type Draft = { base: EditorFile[]; files: EditorFile[] };
type DraftStorage = () => Pick<Storage, "getItem" | "setItem" | "removeItem">;
const draftKey = (userId: string) => `verdant:script-draft:${userId}`;

/** Unsaved work kept in this browser until the database confirms it. */
export function readDraft(userId: string, storage: DraftStorage): Draft | null {
  try {
    const value = JSON.parse(storage().getItem(draftKey(userId)) ?? "null") as Draft | null;
    return value && Array.isArray(value.base) && Array.isArray(value.files) ? value : null;
  } catch { return null; }
}
/** False when the browser refused the write (blocked or full). `files: null` clears the draft. */
export function writeDraft(userId: string, base: EditorFile[], files: EditorFile[] | null, storage: DraftStorage): boolean {
  try {
    if (files) storage().setItem(draftKey(userId), JSON.stringify({ base, files }));
    else storage().removeItem(draftKey(userId));
    return true;
  } catch { return false; }
}
