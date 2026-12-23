import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { supabase } from "./supabase-client.ts";
import { authStore } from "./index.ts";
import { fromRow, SCRIPT_COLUMNS, type ScriptRow } from "./script-rows.ts";
import { createScriptRepo } from "./script-repo.ts";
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

export function scriptRepo(): ScriptRepo {
  const { client, userId } = requireClient();
  return createScriptRepo(client, userId);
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
