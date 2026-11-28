import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { CameraBridge, WorldPoint } from "./FarmScene";

type Props = { cameraBridge: CameraBridge };
type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
type Size = { width: number; height: number };
const INITIAL_ANCHOR: WorldPoint = [2, 2, 0];
const SAMPLE_CODE = `# Verdant — your first farm automation\nwhile True:\n    for x in range(2):\n        for y in range(2):\n            move_to(x, y)\n            if can_harvest():\n                harvest()\n`;
const KEYWORDS = new Set(["while", "True", "False", "for", "in", "if", "else", "elif", "def", "return", "and", "or", "not", "break", "continue"]);
const BUILTINS = new Set(["range", "move_to", "can_harvest", "harvest"]);
function tokenClass(token: string) {
  if (token.startsWith("#")) return "syntax-comment";
  if (/^["']/.test(token)) return "syntax-string";
  if (/^\\d+$/.test(token)) return "syntax-number";
  if (KEYWORDS.has(token)) return "syntax-keyword";
  if (BUILTINS.has(token)) return "syntax-builtin";
  return "";
}
function highlightedLines(source: string) {
  return source.split("\\n").map((line, lineIndex) => {
    const tokens = line.split(/(#.*$|"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\\b\\d+\\b|\\b[A-Za-z_][A-Za-z0-9_]*\\b)/g);
    return <div className="code-highlight__line" key={lineIndex}>{tokens.map((token, index) => {
      const className = tokenClass(token);
      return className ? <span className={className} key={index}>{token}</span> : <span key={index}>{token || " "}</span>;
    })}</div>;
  });
}

export default function CodeEditorWindow({ cameraBridge }: Props) {
  const [anchor, setAnchor] = useState<WorldPoint>(INITIAL_ANCHOR);
  const [size, setSize] = useState<Size>({ width: 520, height: 360 });
  const [minimized, setMinimized] = useState(false);
  const [closed, setClosed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [code, setCode] = useState(SAMPLE_CODE);
  const [screen, setScreen] = useState(() => cameraBridge.projectWorld(INITIAL_ANCHOR));
  const rootRef = useRef<HTMLElement>(null);
  const dragOffset = useRef({ x: 0, y: 0 });
  const dragging = useRef(false);
  const resizeState = useRef<{ edge: ResizeEdge; x: number; y: number; left: number; top: number; width: number; height: number } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const update = () => setScreen(cameraBridge.projectWorld(anchor));
    update();
    return cameraBridge.subscribe(update);
  }, [anchor, cameraBridge]);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    const rect = rootRef.current?.parentElement?.getBoundingClientRect();
    if (!rect || !screen) return;
    dragging.current = true;
    dragOffset.current = { x: event.clientX - rect.left - screen.x, y: event.clientY - rect.top - screen.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const rect = rootRef.current?.parentElement?.getBoundingClientRect();
    if (!rect) return;
    const point = cameraBridge.screenToWorldOnGround(event.clientX - rect.left - dragOffset.current.x, event.clientY - rect.top - dragOffset.current.y);
    if (point) setAnchor(point);
  };
  const startResize = (edge: ResizeEdge) => (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!screen) return;
    resizeState.current = { edge, x: event.clientX, y: event.clientY, left: screen.x, top: screen.y, width: size.width, height: size.height };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = resizeState.current;
    if (!state) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    const west = state.edge.includes("w");
    const north = state.edge.includes("n");
    const width = Math.max(320, Math.min(760, state.width + (west ? -dx : state.edge.includes("e") ? dx : 0)));
    const height = Math.max(180, Math.min(640, state.height + (north ? -dy : state.edge.includes("s") ? dy : 0)));
    const left = west ? state.left + state.width - width : state.left;
    const top = north ? state.top + state.height - height : state.top;
    setSize({ width, height });
    if (west || north) {
      const rect = rootRef.current?.parentElement?.getBoundingClientRect();
      const point = rect && cameraBridge.screenToWorldOnGround(left, top);
      if (point) setAnchor(point);
    }
  };
  const stopPointerAction = () => { dragging.current = false; resizeState.current = null; };
  const syncScroll = () => {
    if (textareaRef.current && highlightRef.current) {
      highlightRef.current.scrollTop = textareaRef.current.scrollTop;
      highlightRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  };
  if (closed || !screen) return null;

  const edges: ResizeEdge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
  return (
    <section ref={rootRef} className={["code-window", minimized ? "code-window--minimized" : "", !screen.visible ? "code-window--offscreen" : ""].filter(Boolean).join(" ")} style={{ left: screen.x, top: screen.y, width: size.width, height: minimized ? 42 : size.height }} aria-label="Python code editor window">
      <div className="code-window__titlebar" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopPointerAction} onPointerCancel={stopPointerAction}>
        <span className="code-window__status" aria-hidden="true" />
        <span className="code-window__title">Verdant</span>
        <span className="code-window__tab">f1</span>
        <span className="code-window__filename">main.py</span>
        <div className="code-window__actions">
          <button className="code-window__control code-window__control--stop" type="button" title="Stop (visual only)" aria-label="Stop" onClick={() => setPaused(true)}>■</button>
          <button className="code-window__control code-window__control--run" type="button" title={paused ? "Run (visual only)" : "Pause (visual only)"} aria-label={paused ? "Run" : "Pause"} onClick={() => setPaused(!paused)}>{paused ? "▶" : "Ⅱ"}</button>
          <button type="button" aria-label={minimized ? "Restore editor" : "Minimize editor"} onClick={() => setMinimized(!minimized)}>{minimized ? "▢" : "—"}</button>
          <button type="button" aria-label="Close editor" onClick={() => setClosed(true)}>×</button>
        </div>
      </div>
      {!minimized && <>
        <div className="code-window__toolbar"><span>{paused ? "Ⅱ Paused · UI preview" : "● Ready · UI preview"}</span><span>Python 3 · Editing only</span></div>
        <div className="code-window__editor" aria-label="Python source editor">
          <pre className="code-highlight" ref={highlightRef} aria-hidden="true">{highlightedLines(code)}</pre>
          <label className="code-window__editor-label" htmlFor="verdant-python-editor">Python source code</label>
          <textarea ref={textareaRef} id="verdant-python-editor" className="code-window__textarea" spellCheck={false} autoCapitalize="off" autoCorrect="off" value={code} onChange={(event) => setCode(event.target.value)} onScroll={syncScroll} />
        </div>
        <footer className="code-window__footer"><span>Ln {code.split("\\n").length}, Col 1</span><span>UTF-8 · {code.length} chars</span></footer>
      </>}
      {!minimized && edges.map((edge) => <div key={edge} className={`code-window__resize code-window__resize--${edge}`} onPointerDown={startResize(edge)} onPointerMove={moveResize} onPointerUp={stopPointerAction} onPointerCancel={stopPointerAction} />)}
    </section>
  );
}
