/** Block mode stores its tree in a header comment, so a block script is ordinary Python saved in the existing `code` field. */
export type BlockKind = "call" | "for" | "while" | "if" | "code";
export type Block = { kind: BlockKind; name: string; args: string; children: Block[] };

const HEADER = "# verdant-blocks:";
export const isContainer = (block: Block) => block.kind === "for" || block.kind === "while" || block.kind === "if";

export function blockText(block: Block): string {
  if (block.kind === "call") return `${block.name}(${block.args})`;
  if (block.kind === "code") return block.args || "pass";
  return `${block.kind} ${block.args || (block.kind === "for" ? "i in range(1)" : "False")}:`;
}

export function serializeBlocks(blocks: readonly Block[]): string {
  const lines = [HEADER + JSON.stringify(blocks)];
  const emit = (list: readonly Block[], indent: string) => {
    for (const block of list) {
      lines.push(indent + blockText(block).replace(/[\r\n]+/g, " "));
      if (!isContainer(block)) continue;
      if (block.children.length) emit(block.children, indent + "    ");
      else lines.push(indent + "    pass");
    }
  };
  emit(blocks, "");
  return lines.join("\n");
}

const isBlock = (value: unknown): value is Block => {
  const block = value as Block;
  return !!block && ["call", "for", "while", "if", "code"].includes(block.kind) && typeof block.name === "string"
    && typeof block.args === "string" && Array.isArray(block.children) && block.children.every(isBlock);
};

/** null = not a block script. */
export function parseBlocks(code: string): Block[] | null {
  if (!code.startsWith(HEADER)) return null;
  try {
    const value: unknown = JSON.parse(code.slice(HEADER.length).split("\n", 1)[0]);
    return Array.isArray(value) && value.every(isBlock) ? value : null;
  } catch {
    return null;
  }
}

/** The block that generated a 1-based source line. */
export function blockAtLine(blocks: readonly Block[], line: number): Block | null {
  let current = 1;
  const walk = (list: readonly Block[]): Block | null => {
    for (const block of list) {
      if (++current === line) return block;
      if (!isContainer(block)) continue;
      if (!block.children.length) { if (++current === line) return block; continue; }
      const found = walk(block.children);
      if (found) return found;
    }
    return null;
  };
  return walk(blocks);
}

/**
 * Returns a new tree. With `next`, the block at `path` is replaced by what it returns.
 * With `next` = null, the child at `moveUp` inside the container at `path` swaps with the one above it.
 */
export function editAt(blocks: Block[], path: readonly number[], next: ((block: Block) => Block[]) | null, moveUp = 0): Block[] {
  if (next === null && path.length === 0) {
    const copy = [...blocks];
    if (moveUp > 0) [copy[moveUp - 1], copy[moveUp]] = [copy[moveUp], copy[moveUp - 1]];
    return copy;
  }
  const [head, ...rest] = path;
  return blocks.flatMap((block, index) => {
    if (index !== head) return [block];
    if (next !== null && rest.length === 0) return next(block);
    return [{ ...block, children: editAt(block.children, rest, next, moveUp) }];
  });
}
