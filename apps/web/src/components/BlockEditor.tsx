import { useState } from "react";
import type { DragEvent } from "react";
import type { ApiDescriptor } from "../game-core/index.ts";
import { blockAtLine, duplicateAt, editAt, getAt, indentBlock, insertAt, isContainer, moveBlock, outdentBlock, serializeBlocks, type Block, type BlockKind } from "../editor/blocks.ts";

type Props = { blocks: Block[]; apis: readonly ApiDescriptor[]; errorLine: number | null; onChange: (code: string) => void };
type DragPayload = { source: number[] | null; block: Block };
const CONTROLS: { kind: BlockKind; label: string; args: string }[] = [
  { kind: "for", label: "for loop", args: "i in range(3)" },
  { kind: "while", label: "while loop", args: "True" },
  { kind: "if", label: "if condition", args: "can_harvest()" },
  { kind: "function", label: "function", args: "my_function()" },
  { kind: "code", label: "Python line", args: "x = 0" },
];
const DEFAULT_ARGS: Record<string, string> = { move: "North", can_move: "North", swap: "North", plant: "Entities.Bush", use_item: "Items.Water" };
const makeBlock = (kind: BlockKind, name: string, args: string): Block => ({ kind, name, args, children: [] });

export default function BlockEditor({ blocks, apis, errorLine, onChange }: Props) {
  const [dragging, setDragging] = useState<DragPayload | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const failed = errorLine === null ? null : blockAtLine(blocks, errorLine);
  const commit = (next: Block[]) => onChange(serializeBlocks(next));
  const payload = (event: DragEvent): DragPayload | null => {
    try { return JSON.parse(event.dataTransfer.getData("application/x-verdant-block")) as DragPayload; } catch { return dragging; }
  };
  const startToolDrag = (event: DragEvent, block: Block) => {
    const data = { source: null, block };
    event.dataTransfer.setData("application/x-verdant-block", JSON.stringify(data));
    event.dataTransfer.effectAllowed = "copy";
    setDragging(data);
  };
  const startBlockDrag = (event: DragEvent, path: number[], block: Block) => {
    const data = { source: path, block };
    event.dataTransfer.setData("application/x-verdant-block", JSON.stringify(data));
    event.dataTransfer.effectAllowed = "move";
    setDragging(data);
  };
  const drop = (event: DragEvent, parent: number[], index: number) => {
    event.preventDefault(); event.stopPropagation();
    const data = payload(event);
    if (!data) return;
    let next = blocks;
    if (data.source) {
      const sourceParent = data.source.slice(0, -1);\n      const sourceIndex = data.source[data.source.length - 1];\n      if (sourceParent.length === parent.length && sourceParent.every((v, i) => v === parent[i]) && sourceIndex === index) {\n        setDragging(null); setDropTarget(null); return;\n      }
      next = moveBlock(blocks, data.source, parent, index);
      if (next === blocks) return;
    } else next = insertAt(blocks, parent, index, data.block);
    commit(next); setDragging(null); setDropTarget(null);
  };
  const add = (block: Block, parent: number[] = []) => {
    const list = parent.length ? getAt(blocks, parent)?.children ?? [] : blocks;
    commit(insertAt(blocks, parent, list.length, block));
  };
  const render = (list: Block[], parent: number[]) => (
    <>
      {list.map((block, index) => {
        const path = [...parent, index], key = path.join(".");
        const isSelected = dropTarget === key + ":inside";
        return (
          <div className="block-slot" key={key}>
            <div className={["block-drop-line", dropTarget === key + ":before" ? "is-over" : ""].join(" ")} onDragOver={event => { event.preventDefault(); setDropTarget(key + ":before"); }} onDragLeave={() => setDropTarget(null)} onDrop={event => drop(event, parent, index)} />
            <div className={["block", block === failed ? "is-error" : "", dragging?.source?.join(".") === key ? "is-dragging" : ""].filter(Boolean).join(" ")}>
              <div className="block__row">
                <span className="block__grip" draggable onDragStart={event => startBlockDrag(event, path, block)} aria-label="Drag block" title="Drag to move">⠿</span>
                <strong>{block.kind === "call" ? block.name : block.kind === "code" ? "Python" : block.kind}</strong>
                {block.kind !== "else" && <input aria-label={block.name || block.kind + " value"} value={block.args} spellCheck={false} onChange={event => commit(editAt(blocks, path, current => [{ ...current, args: event.target.value }]))} /> }
                {isContainer(block) && <button type="button" className="block__inside-button" aria-pressed={isSelected} onClick={() => add(makeBlock("code", "", "pass"), path)}>+ inside</button>}
                {block.kind === "if" && <button type="button" onClick={() => {
                  const next = insertAt(blocks, parent, index + 1, makeBlock("else", "", ""));
                  commit(next);
                }}>+ else</button>}
                <button type="button" title="Indent into previous container" aria-label="Indent block" disabled={index === 0 || !isContainer(list[index - 1])} onClick={() => commit(indentBlock(blocks, path))}>→</button>
                <button type="button" title="Move one level out" aria-label="Outdent block" disabled={path.length < 2} onClick={() => commit(outdentBlock(blocks, path))}>←</button>
                <button type="button" title="Duplicate block" aria-label="Duplicate block" onClick={() => commit(duplicateAt(blocks, path))}>⧉</button>
                <button type="button" title="Move up" aria-label="Move up" disabled={index === 0} onClick={() => commit(moveBlock(blocks, path, parent, index - 1))}>↑</button>
                <button type="button" title="Move down" aria-label="Move down" disabled={index === list.length - 1} onClick={() => commit(moveBlock(blocks, path, parent, index + 2))}>↓</button>
                <button type="button" aria-label="Delete block" onClick={() => commit(editAt(blocks, path, () => []))}>×</button>
              </div>
              {isContainer(block) && <div className={["block__body", isSelected ? "is-over" : ""].join(" ")} onDragOver={event => { event.preventDefault(); event.stopPropagation(); setDropTarget(key + ":inside"); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null); }} onDrop={event => drop(event, path, block.children.length)}>
                {!block.children.length && <div className="block__body-label">Drop blocks here</div>}
                {render(block.children, path)}
              </div>}
            </div>
            <div className={["block-drop-line", dropTarget === key + ":after" ? "is-over" : ""].join(" ")} onDragOver={event => { event.preventDefault(); setDropTarget(key + ":after"); }} onDragLeave={() => setDropTarget(null)} onDrop={event => drop(event, parent, index + 1)} />
          </div>
        );
      })}
    </>
  );

  return (
    <div className="block-editor">
      <aside className="block-editor__list" aria-label="Block toolbox">
        <div className="block-editor__group-label">CONTROL</div>
        {CONTROLS.map(item => {
          const block = makeBlock(item.kind, "", item.args);
          return <button key={item.kind} type="button" draggable onDragStart={event => startToolDrag(event, block)} onClick={() => add(block)}>{item.label}</button>;
        })}
        <div className="block-editor__group-label">ACTIONS</div>
        {apis.map(api => {
          const block = makeBlock("call", api.name, DEFAULT_ARGS[api.name] ?? "");
          return <button key={api.name} type="button" draggable title={api.summary} onDragStart={event => startToolDrag(event, block)} onClick={() => add(block)}>{api.name}()</button>;
        })}
        <p className="block-editor__hint">Drag blocks into the workspace. Drop inside a loop, condition or function to nest them.</p>
      </aside>
      <section className="block-editor__workspace" aria-label="Block workspace" onDragOver={event => event.preventDefault()} onDrop={event => drop(event, [], blocks.length)}>
        {blocks.length ? render(blocks, []) : <p className="block-editor__empty">Drag a block here or select one from the toolbox.</p>}
        <div className={["block-root-drop", dropTarget === "root" ? "is-over" : ""].join(" ")} onDragOver={event => { event.preventDefault(); setDropTarget("root"); }} onDragLeave={() => setDropTarget(null)} onDrop={event => drop(event, [], blocks.length)}>+ Add to end</div>
      </section>
    </div>
  );
}
