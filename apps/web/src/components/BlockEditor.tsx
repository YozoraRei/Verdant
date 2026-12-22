import { useState } from "react";
import type { ApiDescriptor } from "../game-core/index.ts";
import { blockAtLine, editAt, isContainer, serializeBlocks, type Block, type BlockKind } from "../editor/blocks.ts";

type Props = { blocks: Block[]; apis: readonly ApiDescriptor[]; errorLine: number | null; onChange: (code: string) => void };

const CONTROLS: { kind: BlockKind; label: string; args: string }[] = [
  { kind: "for", label: "for", args: "i in range(3)" },
  { kind: "while", label: "while", args: "True" },
  { kind: "if", label: "if", args: "can_harvest()" },
  { kind: "code", label: "Python line", args: "x = 0" },
];
const DEFAULT_ARGS: Record<string, string> = { move: "North", can_move: "North", swap: "North", plant: "Entities.Bush", use_item: "Items.Water" };

export default function BlockEditor({ blocks, apis, errorLine, onChange }: Props) {
  /** Position of the container that new blocks go into; [] = top level. Positions survive re-parsing, object identity does not. */
  const [target, setTarget] = useState<number[]>([]);
  const failed = errorLine === null ? null : blockAtLine(blocks, errorLine);
  const commit = (next: Block[]) => onChange(serializeBlocks(next));
  const add = (kind: BlockKind, name: string, args: string) => {
    const block: Block = { kind, name, args, children: [] };
    commit(target.length ? editAt(blocks, target, parent => [{ ...parent, children: [...parent.children, block] }]) : [...blocks, block]);
  };

  const render = (list: Block[], parent: number[]) => list.map((block, index) => {
    const path = [...parent, index];
    const selected = path.join() === target.join();
    return (
      <div key={index} className={["block", block === failed ? "is-error" : "", selected ? "is-selected" : ""].filter(Boolean).join(" ")}>
        <div className="block__row">
          <strong>{block.kind === "call" ? block.name : block.kind === "code" ? "line" : block.kind}</strong>
          <input aria-label={`${block.name || block.kind} value`} value={block.args} spellCheck={false} onChange={event => commit(editAt(blocks, path, current => [{ ...current, args: event.target.value }]))} />
          {isContainer(block) && <button type="button" aria-pressed={selected} onClick={() => setTarget(selected ? [] : path)}>{selected ? "Done" : "Add inside"}</button>}
          <button type="button" aria-label="Move up" disabled={index === 0} onClick={() => { setTarget([]); commit(editAt(blocks, parent, null, index)); }}>↑</button>
          <button type="button" aria-label="Delete block" onClick={() => { setTarget([]); commit(editAt(blocks, path, () => [])); }}>×</button>
        </div>
        {block.children.length > 0 && <div className="block__children">{render(block.children, path)}</div>}
      </div>
    );
  });

  return (
    <div className="block-editor">
      <div className="block-editor__list" aria-label="Block list">
        {CONTROLS.map(item => <button key={item.label} type="button" onClick={() => add(item.kind, "", item.args)}>{item.label}</button>)}
        {apis.map(api => <button key={api.name} type="button" title={api.summary} onClick={() => add("call", api.name, DEFAULT_ARGS[api.name] ?? "")}>{api.name}</button>)}
      </div>
      <div className="block-editor__workspace" aria-label="Block workspace">
        {blocks.length ? render(blocks, []) : <p>Pick a block from the list to start.</p>}
      </div>
    </div>
  );
}
