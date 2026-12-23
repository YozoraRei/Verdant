/** Block tree model and the Python it generates. The tree is stored apart from the player's script. */
export type BlockKind = "call" | "for" | "while" | "if" | "else-if" | "else" | "function" | "code";
export type Block = { kind: BlockKind; name: string; args: string; children: Block[] };
const HEADER = "# verdant-blocks:";
const CONTAINERS: BlockKind[] = ["for", "while", "if", "else-if", "else", "function"];
export const isContainer = (block: Block) => CONTAINERS.includes(block.kind);

export function blockText(block: Block): string {
  if (block.kind === "call") return `${block.name}(${block.args})`;
  if (block.kind === "code") return block.args || "pass";
  if (block.kind === "else") return "else:";
  if (block.kind === "else-if") return `elif ${block.args || "False"}:`;
  if (block.kind === "function") return `def ${block.args || "my_function()"}:`;
  return `${block.kind} ${block.args || (block.kind === "for" ? "i in range(1)" : "False")}:`;
}

const isStatement = (block: Block) => isContainer(block) || !blockText(block).trim().startsWith("#");
/** A container needs `pass` when it holds nothing Python would count as a statement. */
const needsPass = (block: Block) => !block.children.some(isStatement);

/** The Python program a block tree stands for. */
export function generatePython(blocks: readonly Block[]): string {
  const lines: string[] = [];
  const emit = (list: readonly Block[], indent: string) => {
    for (const block of list) {
      lines.push(indent + blockText(block).replace(/[\r\n]+/g, " "));
      if (!isContainer(block)) continue;
      emit(block.children, indent + "    ");
      if (needsPass(block)) lines.push(indent + "    pass");
    }
  };
  emit(blocks, "");
  return lines.join("\n");
}

/** Old single-field format. Only read now, except by tests. */
export function serializeBlocks(blocks: readonly Block[]): string {
  return `${HEADER}${JSON.stringify(blocks)}\n${generatePython(blocks)}`;
}
const isBlock = (value: unknown): value is Block => {
  const block = value as Block;
  return !!block && ["call", "for", "while", "if", "else-if", "else", "function", "code"].includes(block.kind)
    && typeof block.name === "string" && typeof block.args === "string"
    && Array.isArray(block.children) && block.children.every(isBlock);
};
/**
 * Reads the header of the old format. Older builds separated it from the body with the two characters `\n`, which can
 * also occur inside the JSON itself, so every candidate end is tried until one is a valid tree.
 */
export function parseBlocks(code: string): Block[] | null {
  if (!code.startsWith(HEADER)) return null;
  const rest = code.slice(HEADER.length);
  const ends = [...rest.matchAll(/\n|\\n/g)].map(match => match.index);
  for (const end of [...ends, rest.length]) {
    try {
      const value: unknown = JSON.parse(rest.slice(0, end));
      if (Array.isArray(value) && value.every(isBlock)) return value;
    } catch { /* not the end of the header */ }
  }
  return null;
}
/** The block that produced a 1-based line of `generatePython`. */
export function blockAtLine(blocks: readonly Block[], line: number): Block | null {
  let current = 0;
  const walk = (list: readonly Block[]): Block | null => {
    for (const block of list) {
      if (++current === line) return block;
      if (!isContainer(block)) continue;
      const found = walk(block.children);
      if (found) return found;
      if (needsPass(block) && ++current === line) return block;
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
  return insertAt(removed, adjustedParent, destinationIndex, moving);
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
