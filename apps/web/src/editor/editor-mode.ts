/**
 * Script and Block mode each keep their own data. Switching only regenerates the other side when that side has not
 * been edited since the two were last in step; otherwise both are kept and the player decides.
 */
import { generatePython, parseBlocks, type Block } from "./blocks.ts";

export type EditorMode = "script" | "blocks";
export type BlockWorkspace = {
  version: 1;
  blocks: Block[];
  /** Script text and block program at the last conversion, used to tell which side changed since. */
  syncedScript: string;
  syncedPython: string;
};
export type ModeContent = { code: string; mode?: EditorMode; workspace?: BlockWorkspace | null };
export type SwitchResult = { patch: ModeContent; notice: string | null };

export const emptyWorkspace = (): BlockWorkspace => ({ version: 1, blocks: [], syncedScript: "", syncedPython: "" });

/** The program that Run, Step and imports use: always the mode the player is looking at. */
export const activeSource = (file: ModeContent): string =>
  file.mode === "blocks" && file.workspace ? generatePython(file.workspace.blocks) : file.code;

/** Files saved by older builds kept the block tree inside the script text. */
export function upgradeLegacy<T extends ModeContent>(file: T): T {
  if (file.workspace) return file;
  const blocks = parseBlocks(file.code);
  if (!blocks) return file;
  const python = generatePython(blocks);
  return { ...file, code: python, mode: "blocks", workspace: { version: 1, blocks, syncedScript: python, syncedPython: python } };
}

const synced = (blocks: Block[], script: string): BlockWorkspace =>
  ({ version: 1, blocks, syncedScript: script, syncedPython: generatePython(blocks) });

class Unsupported extends Error {}

/** Converts the supported subset of Python into blocks, or says which line cannot be represented. */
export function pythonToBlocks(source: string): { blocks: Block[] } | { error: string } {
  const root: Block[] = [];
  const stack: { indent: number; list: Block[] }[] = [{ indent: 0, list: root }];
  let opened: Block | null = null;
  try {
    source.replace(/\r\n?/g, "\n").split("\n").forEach((raw, index) => {
      const fail = () => { throw new Unsupported(`Line ${index + 1} cannot be shown as a block.`); };
      const text = raw.trim();
      if (!text) return;
      const indent = raw.slice(0, raw.length - raw.trimStart().length).replace(/\t/g, "    ").length;
      const comment = text.startsWith("#");
      if (opened && !comment) {
        if (indent <= stack[stack.length - 1].indent) fail();
        stack.push({ indent, list: opened.children });
        opened = null;
      }
      if (!comment) {
        while (indent < stack[stack.length - 1].indent) stack.pop();
        if (indent !== stack[stack.length - 1].indent) fail();
      }
      // Strings and comments are blanked so brackets and colons inside them are ignored.
      const bare = text.replace(/("""|''')[\s\S]*?\1/g, "0").replace(/(["'])(?:\\.|(?!\1).)*\1/g, "0").replace(/#.*$/, "").trim();
      const depth = [...bare].reduce((sum, char) => sum + ("([{".includes(char) ? 1 : ")]}".includes(char) ? -1 : 0), 0);
      if (depth !== 0 || bare.endsWith("\\") || /"""|'''|["']/.test(bare)) fail();
      const list = opened && comment ? (opened as Block).children : stack[stack.length - 1].list;
      const make = (kind: Block["kind"], name: string, args: string): Block => ({ kind, name, args, children: [] });
      if (comment) { list.push(make("code", "", text)); return; }
      const header = /^(for|while|if|elif|def)\s+(.+):$/.exec(text) ?? /^(else)\s*():$/.exec(text);
      if (header) {
        const kind = header[1] === "elif" ? "else-if" : header[1] === "def" ? "function" : header[1] as Block["kind"];
        opened = make(kind, "", header[2]);
        list.push(opened);
        return;
      }
      if (bare.endsWith(":") || bare.startsWith("@") || /^(for|while|if|elif|else|def|class|try|except|finally|with|match|case|async)\b.*:/.test(bare)) fail();
      const call = /^([A-Za-z_]\w*)\((.*)\)$/.exec(text);
      // `a() + b()` also starts with a name and ends with ")": only a single call gets a call block.
      let level = 0;
      const single = call !== null && [...bare.slice(bare.indexOf("("))].every((char, i, all) => {
        level += char === "(" ? 1 : char === ")" ? -1 : 0;
        return level > 0 || i === all.length - 1;
      });
      list.push(single ? make("call", call[1], call[2]) : make("code", "", text));
    });
    if (opened) return { error: "The last block has no body." };
  } catch (error) {
    if (error instanceof Unsupported) return { error: error.message };
    throw error;
  }
  return { blocks: root };
}

export function switchMode(file: ModeContent, target: EditorMode): SwitchResult {
  const workspace = file.workspace ?? null;
  const python = workspace ? generatePython(workspace.blocks) : "";
  const scriptChanged = !workspace || file.code !== workspace.syncedScript;
  const blocksChanged = !!workspace && python !== workspace.syncedPython;
  const keptBoth = "Both versions have their own edits, so each was kept. Use “Replace” to overwrite this one.";
  const patch: ModeContent = { code: file.code, mode: target, workspace };

  if (target === "script") {
    if (!workspace || !blocksChanged) return { patch, notice: null };
    if (scriptChanged && file.code.trim()) return { patch, notice: keptBoth };
    return { patch: { code: python, mode: target, workspace: synced(workspace.blocks, python) }, notice: null };
  }
  if (workspace && !scriptChanged) return { patch, notice: null };
  if (workspace && blocksChanged) return { patch, notice: keptBoth };
  const converted = pythonToBlocks(file.code);
  if ("error" in converted) {
    // Existing blocks stay usable; without any, stay in Script mode rather than show a partial program.
    return workspace
      ? { patch, notice: `${converted.error} Your script is unchanged; these are the earlier blocks.` }
      : { patch: { ...patch, mode: "script" }, notice: `${converted.error} Staying in Script mode.` };
  }
  return { patch: { code: file.code, mode: target, workspace: synced(converted.blocks, file.code) }, notice: null };
}

/** The explicit "Replace" action: rebuild the visible side from the other one. */
export function replaceFromOther(file: ModeContent): SwitchResult {
  const workspace = file.workspace;
  if (file.mode === "blocks") {
    const converted = pythonToBlocks(file.code);
    if ("error" in converted) return { patch: file, notice: converted.error };
    return { patch: { ...file, workspace: synced(converted.blocks, file.code) }, notice: null };
  }
  if (!workspace) return { patch: file, notice: null };
  const python = generatePython(workspace.blocks);
  return { patch: { ...file, code: python, workspace: synced(workspace.blocks, python) }, notice: null };
}
