/** Mapping between `player_scripts` rows and editor files. */
import type { EditorFile } from "../components/CodeEditorWindow.tsx";
import { upgradeLegacy, type BlockWorkspace } from "../editor/editor-mode.ts";

export const SCRIPT_COLUMNS = "id,name,source,block_workspace,editor_mode,revision,x,y,width,height,minimized,z_index";
const COLUMN: Record<string, string> = {
  name: "name", code: "source", workspace: "block_workspace", mode: "editor_mode",
  x: "x", y: "y", width: "width", height: "height", minimized: "minimized", zIndex: "z_index",
};

/** Only fields present in `patch` become columns, so an absent field is never written as null. */
export function toRow(patch: Partial<EditorFile>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(patch)
    .filter(([key, value]) => key in COLUMN && value !== undefined)
    .map(([key, value]) => [COLUMN[key], value]));
}

export type ScriptRow = {
  id: string; name: string; source: string; block_workspace: BlockWorkspace | null; editor_mode: "script" | "blocks";
  revision: number; x: number; y: number; width: number; height: number; minimized: boolean; z_index: number;
};
export function fromRow(row: ScriptRow): EditorFile {
  return {
    id: row.id, name: row.name, code: row.source, workspace: row.block_workspace, mode: row.editor_mode,
    revision: Number(row.revision), x: row.x, y: row.y, width: row.width, height: row.height,
    minimized: row.minimized, zIndex: row.z_index,
  };
}
/** The row as the editor should show it. The untouched row stays the sync baseline, so an upgrade gets saved. */
export const toEditor = (file: EditorFile): EditorFile => upgradeLegacy(file);
