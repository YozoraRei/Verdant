/** Block mode stores a validated block tree in a header comment; the body remains executable Python. */
export type BlockKind = "call" | "for" | "while" | "if" | "else-if" | "else" | "function" | "code";
export type Block = { kind: BlockKind; name: string; args: string; children: Block[] };
const HEADER = "# verdant-blocks:";
const CONTAINERS: BlockKind[] = ["for", "while", "if", "else-if", "else", "function"];
const KINDS = new Set<BlockKind>(["call", "for", "while", "if", "else-if", "else", "function", "code"]);
export const isContainer = (block: Block) => CONTAINERS.includes(block.kind);

export function blockText(block: Block): string {
  if (block.kind === "call") return `${block.name}(${block.args})`;
  if (block.kind === "code") return block.args || "pass";
  if (block.kind === "else") return "else:";
  if (block.kind === "else-if") return `elif ${block.args || "False"}:`;
  if (block.kind === "function") return `def ${block.args || "my_function()"}:`;
  return `${block.kind} ${block.args || (block.kind === "for" ? "i in range(1)" : "False")}:`;
}

function validateBlockList(blocks: readonly Block[]): void {
  let conditional: "open" | "closed" | null = null;
  for (const block of blocks) {
    if (!block || !KINDS.has(block.kind) || typeof block.name !== "string" || typeof block.args !== "string" || !Array.isArray(block.children)) {
      throw new TypeError("Invalid block structure.");
    }
    if (!isContainer(block) && block.children.length) throw new TypeError("Only control and function blocks can contain child blocks.");
    if (block.kind === "else-if") {
      if (conditional !== "open") throw new SyntaxError("else if must follow an if or another else if at the same level.");
    } else if (block.kind === "else") {
      if (conditional !== "open") throw new SyntaxError("else must follow an if or else if at the same level.");
      conditional = "closed";
    } else {
      conditional = block.kind === "if" ? "open" : null;
    }
    validateBlockList(block.children);
  }
}

function emitBlock(block: Block, indent: string, lines: string[]): void {
  const source = blockText(block).replace(/\r\n?/g, "\n");
  const sourceLines = source.split("\n");
  for (const line of sourceLines) lines.push(indent + line);
  if (!isContainer(block)) return;
  if (block.children.length) {
    for (const child of block.children) emitBlock(child, indent + "    ", lines);
  } else {
    lines.push(indent + "    pass");
  }
}

export function serializeBlocks(blocks: readonly Block[]): string {
  validateBlockList(blocks);
  const lines = [HEADER + JSON.stringify(blocks)];
  for (const block of blocks) emitBlock(block, "", lines);
  return lines.join("\n");
}

const isBlock = (value: unknown): value is Block => {
  if (!value || typeof value !== "object") return false;
  const block = value as Block;
  return KINDS.has(block.kind) && typeof block.name === "string" && typeof block.args === "string"
    && Array.isArray(block.children) && block.children.every(isBlock);
};
export function parseBlocks(code: string): Block[] | null {
  if (!code.startsWith(HEADER)) return null;
  try {
    const value: unknown = JSON.parse(code.slice(HEADER.length).split("\n", 1)[0]);
    if (!Array.isArray(value) || !value.every(isBlock)) return null;
    validateBlockList(value);
    return value;
  } catch { return null; }
}

/** Parse a safe, deliberately small Python statement subset into editable blocks.
 * Unsupported or ambiguous source is kept as one raw Python block, never discarded.
 */
export function parsePythonBlocks(source: string): Block[] | null {
  const normalized = source.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!normalized.trim()) return [];
  const lines = normalized.split("\n");
  const root: Block[] = [];
  const stack: { indent: number; block: Block }[] = [];
  let previousIndent = -1;
  let previousWasHeader = false;
  const header = /^(for|while|if|elif|else|def)\b.*:\s*(?:#.*)?$/;
  const indentOf = (line: string) => line.match(/^[ \t]*/)?.[0].replace(/\t/g, "    ").length ?? 0;
  for (const line of lines) {
    const indent = indentOf(line);
    while (stack.length && indent <= stack.at(-1)!.indent) stack.pop();
    const parent = stack.at(-1)?.block;
    if (!line.trim() || /^\s*#/.test(line)) {
      const target = parent?.children ?? root;
      target.push({ kind: "code", name: "", args: line.trimStart(), children: [] });
      continue;
    }
    if ((!parent && indent > 0) || (previousIndent >= 0 && indent > previousIndent && !previousWasHeader)) {
      return [{ kind: "code", name: "", args: normalized, children: [] }];
    }
    if (parent && !isContainer(parent)) return [{ kind: "code", name: "", args: normalized, children: [] }];
    const target = parent?.children ?? root;
    const text = line.trim();
    const match = header.exec(text);
    if (match) {
      const keyword = match[1];
      const kind: BlockKind = keyword === "elif" ? "else-if" : keyword === "def" ? "function" : keyword as BlockKind;
      const args = kind === "else" ? "" : text.slice(keyword.length, -1).trim();
      const block: Block = { kind, name: "", args, children: [] };
      target.push(block);
      stack.push({ indent, block });
      previousIndent = indent;
      previousWasHeader = true;
      continue;
    }
    // Calls, assignments, imports, returns, expressions and all other Python statements
    // are preserved as source rather than being forced into a Game API call shape.
    target.push({ kind: "code", name: "", args: text, children: [] });
    previousIndent = indent;
    previousWasHeader = false;
  }
  try { validateBlockList(root); } catch { return [{ kind: "code", name: "", args: normalized, children: [] }]; }
  return root;
}

export function blockAtLine(blocks: readonly Block[], line: number): Block | null {
  let current = 1;
  const walk = (list: readonly Block[]): Block | null => {
    for (const block of list) {
      if (++current === line) return block;
      if (block.kind === "code") {
        current += Math.max(0, block.args.split("\n").length - 1);
        continue;
      }
      if (!isContainer(block)) continue;
      if (!block.children.length) { if (++current === line) return block; continue; }
      const found = walk(block.children);
      if (found) return found;
    }
    return null;
  };
  return walk(blocks);
}
export function editAt(blocks: Block[], path: readonly number[], next: ((block: Block) => Block[]) | null, moveUp = 0): Block[] {
  if (next === null && path.length === 0) {
    const copy = [...blocks];
    if (moveUp > 0 && moveUp < copy.length) [copy[moveUp - 1], copy[moveUp]] = [copy[moveUp], copy[moveUp - 1]];
    return copy;
  }
  const [head, ...rest] = path;
  return blocks.flatMap((block, index) => {
    if (index !== head) return [block];
    if (next !== null && rest.length === 0) return next(block);
    return [{ ...block, children: editAt(block.children, rest, next, moveUp) }];
  });
}
const samePath = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const isAncestor = (a: readonly number[], b: readonly number[]) => a.length < b.length && a.every((v, i) => v === b[i]);
export function moveBlock(blocks: Block[], from: readonly number[], toParent: readonly number[], index: number): Block[] {
  if (!from.length || isAncestor(from, toParent) || samePath(from, toParent)) return blocks;
  const sourceParent = from.slice(0, -1), sourceIndex = from[from.length - 1];
  let moving: Block | undefined;
  let removed: Block[];
  if (!sourceParent.length) {
    removed = [...blocks];
    [moving] = removed.splice(sourceIndex, 1);
  } else {
    removed = editAt(blocks, sourceParent, parent => {
      const children = [...parent.children];
      [moving] = children.splice(sourceIndex, 1);
      return [{ ...parent, children }];
    });
  }
  if (!moving) return blocks;
  const sameList = samePath(sourceParent, toParent);
  const adjustedParent = [...toParent];
  if (sourceParent.length < toParent.length && sourceParent.every((value, i) => toParent[i] === value)) {
    const affectedIndex = sourceParent.length;
    if (adjustedParent[affectedIndex] > sourceIndex) adjustedParent[affectedIndex] -= 1;
  }
  const destinationIndex = sameList && sourceIndex < index ? index - 1 : index;
  const next = insertAt(removed, adjustedParent, destinationIndex, moving);
  try { validateBlockList(next); return next; } catch { return blocks; }
}
export function insertAt(blocks: Block[], parent: readonly number[], index: number, block: Block): Block[] {
  if (!parent.length) { const next = [...blocks]; next.splice(index, 0, block); return next; }
  return editAt(blocks, parent, current => {
    if (!isContainer(current)) return [current];
    const children = [...current.children]; children.splice(index, 0, block);
    return [{ ...current, children }];
  });
}
export function indentBlock(blocks: Block[], path: readonly number[]): Block[] {
  if (!path.length || path[path.length - 1] === 0) return blocks;
  const parent = path.slice(0, -1), index = path[path.length - 1];
  const siblings = parent.length ? getAt(blocks, parent)?.children ?? [] : blocks;
  const previous = siblings[index - 1];
  if (!previous || !isContainer(previous)) return blocks;
  return moveBlock(blocks, path, [...parent, index - 1], previous.children.length);
}
export function outdentBlock(blocks: Block[], path: readonly number[]): Block[] {
  if (path.length < 2) return blocks;
  const containerPath = path.slice(0, -1);
  const container = getAt(blocks, containerPath);
  if (!container) return blocks;
  return moveBlock(blocks, path, containerPath.slice(0, -1), containerPath[containerPath.length - 1] + 1);
}
export function getAt(blocks: readonly Block[], path: readonly number[]): Block | null {
  let list = blocks, found: Block | undefined;
  for (const index of path) { found = list[index]; if (!found) return null; list = found.children; }
  return found ?? null;
}
export function duplicateAt(blocks: Block[], path: readonly number[]): Block[] {
  const target = getAt(blocks, path);
  if (!target) return blocks;
  const parent = path.slice(0, -1), index = path[path.length - 1];
  return insertAt(blocks, parent, index + 1, structuredClone(target));
}
