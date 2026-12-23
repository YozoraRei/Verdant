import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { supabase } from "./supabase-client.ts";
import { authStore } from "./index.ts";
import { fromRow, toRow, SCRIPT_COLUMNS, type ScriptRow } from "./script-rows.ts";
import type { ScriptRepo } from "./script-sync.ts";
import { upgradeLegacy } from "../editor/editor-mode.ts";
import { ITEM_IDS, type ItemId } from "../game-core/farm/items.ts";

export type PlayerInventory = Record<ItemId, number>;
export type PlayerData = {
  inventory: PlayerInventory;
  unlocked_nodes: string[];
  scripts: EditorFile[];
};

const emptyInventory = (): PlayerInventory => Object.fromEntries(ITEM_IDS.map(id => [id, 0])) as PlayerInventory;

function requireClient() {
  if (!supabase) throw new Error("Supabase is not configured.");
  const userId = authStore.getState().user?.id;
  if (!userId) throw new Error("A signed-in account is required to access player data.");
  return { client: supabase, userId };
}

export async function loadPlayerData(): Promise<PlayerData> {
  const { client, userId } = requireClient();
  const [stateResult, scriptsResult] = await Promise.all([
    client.from("player_state").select("inventory,unlocked_nodes").eq("user_id", userId).single(),
    client.from("player_scripts").select(SCRIPT_COLUMNS).eq("user_id", userId).order("z_index", { ascending: true }),
  ]);
  if (stateResult.error) throw new Error(`Could not load player state: ${stateResult.error.message}`);
  if (scriptsResult.error) throw new Error(`Could not load scripts: ${scriptsResult.error.message}`);
  const inventory = emptyInventory();
  for (const id of ITEM_IDS) {
    const value = Number((stateResult.data.inventory as Record<string, unknown> | null)?.[id] ?? 0);
    inventory[id] = Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  }
  const scripts = ((scriptsResult.data ?? []) as unknown as ScriptRow[]).map(fromRow);
  return {
    inventory,
    unlocked_nodes: Array.isArray(stateResult.data.unlocked_nodes) ? stateResult.data.unlocked_nodes.filter((id: unknown): id is string => typeof id === "string") : ["Loops"],
    scripts,
  };
}

export async function savePlayerState(inventory: Readonly<Record<ItemId, number>>, unlockedNodes: readonly string[]): Promise<void> {
  const { client, userId } = requireClient();
  const cleanInventory = Object.fromEntries(ITEM_IDS.map(id => [id, Math.max(0, Math.floor(Number(inventory[id]) || 0))]));
  const { error } = await client.from("player_state").upsert({
    user_id: userId, inventory: cleanInventory, unlocked_nodes: [...new Set(unlockedNodes)],
  }, { onConflict: "user_id" });
  if (error) throw new Error(`Could not save player state: ${error.message}`);
}

const failed = (error: { message: string }) => new Error(`Could not save scripts: ${error.message}`);
const nameTaken = (error: { code?: string; message: string }) => error.code === "23505" && error.message.includes("player_scripts_unique_name");

/** The repository is bound to one account, so a save that outlives a sign-out cannot write into another one. */
export function scriptRepo(): ScriptRepo {
  const { client, userId } = requireClient();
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
      if (nameTaken(error)) return "name-taken";
      if (error.code !== "23505") throw failed(error);
      // The id exists: an earlier insert reached the database but its reply did not reach us.
      const { data: again, error: retry } = await table().update(toRow(file)).eq("user_id", userId).eq("id", file.id).select("revision").single();
      if (retry) throw failed(retry);
      return Number(again.revision);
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
      const { error } = await query;
      if (error) throw new Error(`Could not remove a deleted script: ${error.message}`);
    },
  };
}

type Draft = { base: EditorFile[]; files: EditorFile[] };
const draftKey = (userId: string) => `verdant:script-draft:${userId}`;
/** Unsaved work kept in this browser until the database confirms it. */
export function readDraft(userId: string): Draft | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(draftKey(userId)) ?? "null") as Draft | null;
    return value && Array.isArray(value.base) && Array.isArray(value.files) ? value : null;
  } catch { return null; }
}
export function writeDraft(userId: string, base: EditorFile[], files: EditorFile[] | null): void {
  try {
    if (files) window.localStorage.setItem(draftKey(userId), JSON.stringify({ base, files }));
    else window.localStorage.removeItem(draftKey(userId));
  } catch { /* storage full or blocked: the database save still runs */ }
}

const GUEST_DATA_KEY = "verdant:guest-player-data";

export function loadGuestData(): PlayerData {
  const fallback: PlayerData = {
    inventory: emptyInventory(), unlocked_nodes: ["Loops"],
    scripts: [{ id: "main", name: "main", code: "", x: 48, y: 64, width: 680, height: 960, minimized: false, zIndex: 1 }],
  };
  try {
    const raw = window.localStorage.getItem(GUEST_DATA_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as Partial<PlayerData>;
    const inventory = emptyInventory();
    for (const id of ITEM_IDS) {
      const value = Number(saved.inventory?.[id] ?? 0);
      inventory[id] = Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
    }
    return {
      inventory,
      unlocked_nodes: Array.isArray(saved.unlocked_nodes) ? saved.unlocked_nodes.filter((id): id is string => typeof id === "string") : ["Loops"],
      scripts: Array.isArray(saved.scripts) && saved.scripts.length ? saved.scripts.map(upgradeLegacy) : fallback.scripts,
    };
  } catch {
    // Keep unreadable data before the next save replaces it.
    try { const raw = window.localStorage.getItem(GUEST_DATA_KEY); if (raw) window.localStorage.setItem(`${GUEST_DATA_KEY}:unreadable`, raw); } catch { /* best effort */ }
    return fallback;
  }
}

export function saveGuestState(inventory: Readonly<Record<ItemId, number>>, unlockedNodes: readonly string[]): void {
  const current = loadGuestData();
  const cleanInventory = Object.fromEntries(ITEM_IDS.map(id => [id, Math.max(0, Math.floor(Number(inventory[id]) || 0))])) as PlayerInventory;
  window.localStorage.setItem(GUEST_DATA_KEY, JSON.stringify({ ...current, inventory: cleanInventory, unlocked_nodes: [...new Set(unlockedNodes)] }));
}

export function saveGuestScripts(files: readonly EditorFile[]): void {
  const current = loadGuestData();
  window.localStorage.setItem(GUEST_DATA_KEY, JSON.stringify({ ...current, scripts: files }));
}
