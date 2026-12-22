import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { supabase } from "./supabase-client.ts";
import { authStore } from "./index.ts";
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
    client.from("player_scripts").select("id,name,source,x,y,width,height,minimized,z_index").eq("user_id", userId).order("z_index", { ascending: true }),
  ]);
  if (stateResult.error) throw new Error(`Could not load player state: ${stateResult.error.message}`);
  if (scriptsResult.error) throw new Error(`Could not load scripts: ${scriptsResult.error.message}`);
  const inventory = emptyInventory();
  for (const id of ITEM_IDS) {
    const value = Number((stateResult.data.inventory as Record<string, unknown> | null)?.[id] ?? 0);
    inventory[id] = Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  }
  const scripts: EditorFile[] = (scriptsResult.data ?? []).map(row => ({
    id: row.id, name: row.name, code: row.source,
    x: row.x, y: row.y, width: row.width, height: row.height,
    minimized: row.minimized, zIndex: row.z_index,
  }));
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

export async function savePlayerScripts(files: readonly EditorFile[]): Promise<void> {
  const { client, userId } = requireClient();
  const rows = files.map(file => ({
    user_id: userId, id: file.id, name: file.name, source: file.code,
    x: file.x, y: file.y, width: file.width, height: file.height,
    minimized: file.minimized, z_index: file.zIndex,
  }));
  if (rows.length) {
    const { error } = await client.from("player_scripts").upsert(rows, { onConflict: "user_id,id" });
    if (error) throw new Error(`Could not save scripts: ${error.message}`);
  }
  const deleteQuery = client.from("player_scripts").delete().eq("user_id", userId);
  const deleteResult = rows.length
    ? await deleteQuery.not("id", "in", `(${rows.map(row => JSON.stringify(row.id)).join(",")})`)
    : await deleteQuery;
  if (deleteResult.error) throw new Error(`Could not remove deleted scripts: ${deleteResult.error.message}`);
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
      scripts: Array.isArray(saved.scripts) && saved.scripts.length ? saved.scripts : fallback.scripts,
    };
  } catch {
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
