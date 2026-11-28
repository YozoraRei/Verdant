import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

export type EditorFile = {
  id: string;
  name: string;
  code: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  zIndex: number;
};

type Props = {
  file: EditorFile;
  scale: number;
  onChange: (id: string, patch: Partial<EditorFile>) => void;
  onClose: (id: string) => void;
  onFocus: (id: string) => void;
};

type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const FLOW_KEYWORDS = new Set(["while", "for", "if", "else", "elif"]);
const KEYWORDS = new Set(["True", "False", "in", "def", "return", "and", "or", "not", "break", "continue"]);
const BUILTINS = new Set(["range", "move_to", "can_harvest", "harvest"]);
const DIRECTIONS = new Set(["North", "East", "South", "West"]);

function tokenClass(token: string) {
  if (token.startsWith("#")) return "syntax-comment";
  if (/^["']/.test(token)) return "syntax-string";
  if (/^\\d+$/.test(token)) return "syntax-number";
  if (FLOW_KEYWORDS.has(token)) return "syntax-flow";
  if (/^(Items|Entities)\.[A-Za-z_][A-Za-z0-9_]*$/.test(token) || DIRECTIONS.has(token)) return "syntax-enum";
  if (KEYWORDS.has(token)) return "syntax-keyword";
  if (BUILTINS.has(token)) return "syntax-builtin";
  return "";
}

function highlightedLines(source: string) {
  return source.split("\n").map((line, lineIndex) => {
    const tokens = line.split(/(#.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:Items|Entities)\.[A-Za-z_][A-Za-z0-9_]*\b|\b\d+\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g);
    return <div className="code-highlight__line" key={lineIndex}>{tokens.map((token, index) => {
      const className = tokenClass(token);
      return className ? <span className={className} key={index}>{token}</span> : <span key={index}>{token || " "}</span>;
    })}</div>;
  });
}

export default function CodeEditorWindow({ file, scale, onChange, onClose, onFocus }: Props) {
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(file.name);
  const [codeScroll, setCodeScroll] = useState({ top: 0, left: 0 });
  const [actionState, setActionState] = useState<"idle" | "running" | "stepped">("idle");
  const drag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  const resize = useRef<{ edge: ResizeEdge; x: number; y: number; file: EditorFile } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button,input")) return;
    event.preventDefault();
    drag.current = { x: event.clientX, y: event.clientY, startX: file.x, startY: file.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onChange(file.id, {
      x: drag.current.startX + (event.clientX - drag.current.x) / scale,
      y: drag.current.startY + (event.clientY - drag.current.y) / scale,
    });
  };
  const startResize = (edge: ResizeEdge) => (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onFocus(file.id);
    resize.current = { edge, x: event.clientX, y: event.clientY, file };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = resize.current;
    if (!state) return;
    const dx = (event.clientX - state.x) / scale;
    const dy = (event.clientY - state.y) / scale;
    const west = state.edge.includes("w");
    const north = state.edge.includes("n");
    const width = Math.max(360, Math.min(900, state.file.width + (west ? -dx : state.edge.includes("e") ? dx : 0)));
    const height = Math.max(220, Math.min(760, state.file.height + (north ? -dy : state.edge.includes("s") ? dy : 0)));
    onChange(file.id, {
      width, height,
      x: west ? state.file.x + state.file.width - width : state.file.x,
      y: north ? state.file.y + state.file.height - height : state.file.y,
    });
  };
  const stopPointer = () => { drag.current = null; resize.current = null; };
  const finishRename = () => {
    const name = draftName.trim();
    if (name) onChange(file.id, { name: name.endsWith(".py") ? name : name + ".py" });
    else setDraftName(file.name);
    setRenaming(false);
  };
  const syncScroll = () => {
    const node = textareaRef.current;
    if (!node) return;
    setCodeScroll({ top: node.scrollTop, left: node.scrollLeft });
  };
  const edges: ResizeEdge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

  return (
    <section
      className={["code-window", file.minimized ? "code-window--minimized" : ""].filter(Boolean).join(" ")}
      style={{ left: file.x, top: file.y, width: file.width, height: file.minimized ? 34 : file.height, zIndex: file.zIndex }}
      aria-label={`Code editor ${file.name}`}
      onPointerDown={() => onFocus(file.id)}
    >
      <div className="code-window__titlebar" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopPointer} onPointerCancel={stopPointer}>
        <div className="code-window__actions">
          <button
            className={["code-window__run", actionState !== "idle" ? "is-active" : ""].filter(Boolean).join(" ")}
            type="button"
            aria-label={actionState === "running" ? "Stop" : "Run"}
            title="Visual control preview — Python runtime is not connected"
            onClick={() => setActionState(current => current === "running" ? "idle" : "running")}
          >{actionState === "running" ? "■" : "▶"}</button>
          <button
            className={["code-window__step", actionState !== "idle" ? "is-active" : ""].filter(Boolean).join(" ")}
            type="button"
            aria-label={actionState === "running" ? "Pause" : "Step"}
            title="Visual control preview — Python runtime is not connected"
            onClick={() => setActionState("stepped")}
          >{actionState === "running" ? "Ⅱ" : "▷"}</button>
        </div>
        {renaming ? (
          <input className="code-window__filename-input" autoFocus value={draftName} onChange={event => setDraftName(event.target.value)} onBlur={finishRename} onKeyDown={event => { if (event.key === "Enter") finishRename(); if (event.key === "Escape") { setDraftName(file.name); setRenaming(false); } }} />
        ) : (
          <button className="code-window__filename" type="button" title="Click to rename" onClick={() => { setDraftName(file.name); setRenaming(true); }}>{file.name}</button>
        )}
        <div className="code-window__window-actions">
          <button type="button" aria-label={file.minimized ? "Restore window" : "Minimize window"} title={file.minimized ? "Restore" : "Minimize"} onClick={() => onChange(file.id, { minimized: !file.minimized })}>{file.minimized ? "▢" : "—"}</button>
          <button type="button" aria-label="Close window" title="Close" onClick={() => onClose(file.id)}>×</button>
        </div>
      </div>
      {!file.minimized && <>
        <div className="code-window__editor">
          <pre className="code-highlight" aria-hidden="true" style={{ transform: `translate(${-codeScroll.left}px, ${-codeScroll.top}px)` }}>{highlightedLines(file.code)}</pre>
          <label className="visually-hidden" htmlFor={`editor-${file.id}`}>Python source code in {file.name}</label>
          <textarea
            ref={textareaRef}
            id={`editor-${file.id}`}
            className="code-window__textarea"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={file.code}
            onChange={event => onChange(file.id, { code: event.target.value })}
            onScroll={syncScroll}
            onKeyDown={event => {
              if (event.key === "Tab") {
                event.preventDefault();
                const node = event.currentTarget;
                const start = node.selectionStart;
                const end = node.selectionEnd;
                const next = file.code.slice(0, start) + "    " + file.code.slice(end);
                onChange(file.id, { code: next });
                requestAnimationFrame(() => { node.selectionStart = node.selectionEnd = start + 4; });
              }
            }}
          />
        </div>
        <footer className="code-window__footer"><span>{file.code.split("\n").length} lines</span><span>UTF-8 · Python</span><span>Runtime not connected</span></footer>
        {edges.map(edge => <div key={edge} className={`code-window__resize code-window__resize--${edge}`} onPointerDown={startResize(edge)} onPointerMove={moveResize} onPointerUp={stopPointer} onPointerCancel={stopPointer} />)}
      </>}
    </section>
  );
}
