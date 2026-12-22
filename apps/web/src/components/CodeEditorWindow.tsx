import { useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import CodeEditor from "./CodeEditor";
import BlockEditor from "./BlockEditor";
import { parseBlocks, parsePythonBlocks, serializeBlocks } from "../editor/blocks.ts";
import type { ApiDescriptor } from "../game-core/index.ts";
import type { PythonApiManifest } from "../game-core/api/api-types.ts";
import type { PythonExecutionSnapshot, PythonExecutionState, PythonRuntimeSnapshot } from "../game-core/runtime/python-runtime-controller.ts";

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
  execution: PythonExecutionSnapshot | null;
  executionBusy: boolean;
  apis: readonly ApiDescriptor[];
  manifest: PythonApiManifest;
  pythonRuntime: PythonRuntimeSnapshot;
  onRetryPython: () => void;
  onChange: (id: string, patch: Partial<EditorFile>) => void;
  onClose: (id: string) => void;
  onFocus: (id: string) => void;
  onRun: (id: string, source: string) => void;
  onStop: () => void;
  onStep: (id: string, source: string) => void;
};

const STATE_LABELS: Record<PythonExecutionState, string> = {
  idle: "Idle", loading: "Waiting for Python", running: "Running", paused: "Paused · Step to continue", completed: "Completed", stopped: "Stopped", error: "Error",
};

type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export default function CodeEditorWindow({ file, scale, execution, executionBusy, apis, manifest, pythonRuntime, onRetryPython, onChange, onClose, onFocus, onRun, onStop, onStep }: Props) {
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(file.name);
  const drag = useRef<{ x: number; y: number; startX: number; startY: number; scale: number } | null>(null);
  const resize = useRef<{ edge: ResizeEdge; x: number; y: number; scale: number; file: EditorFile } | null>(null);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button,input")) return;
    event.preventDefault();
    drag.current = { x: event.clientX, y: event.clientY, startX: file.x, startY: file.y, scale };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onChange(file.id, {
      x: drag.current.startX + (event.clientX - drag.current.x) / drag.current.scale,
      y: drag.current.startY + (event.clientY - drag.current.y) / drag.current.scale,
    });
  };
  const startResize = (edge: ResizeEdge) => (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onFocus(file.id);
    resize.current = { edge, x: event.clientX, y: event.clientY, scale, file };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = resize.current;
    if (!state) return;
    const dx = (event.clientX - state.x) / state.scale;
    const dy = (event.clientY - state.y) / state.scale;
    const west = state.edge.includes("w");
    const north = state.edge.includes("n");
    const width = Math.max(360, Math.min(2400, state.file.width + (west ? -dx : state.edge.includes("e") ? dx : 0)));
    const height = Math.max(300, Math.min(1800, state.file.height + (north ? -dy : state.edge.includes("s") ? dy : 0)));
    onChange(file.id, {
      width, height,
      x: west ? state.file.x + state.file.width - width : state.file.x,
      y: north ? state.file.y + state.file.height - height : state.file.y,
    });
  };
  const stopPointer = () => { drag.current = null; resize.current = null; };
  const finishRename = () => {
    const name = draftName.trim();
    // Script names are Python module identifiers, not editable file extensions.
    if (/^[A-Za-z_]\w*$/.test(name)) onChange(file.id, { name });
    else setDraftName(file.name);
    setRenaming(false);
  };
  const running = execution !== null && (execution.state === "running" || execution.state === "loading" || execution.state === "paused");
  const state: PythonExecutionState = execution?.state ?? "idle";
  const blocks = useMemo(() => parseBlocks(file.code), [file.code]);
  const errorLine = execution?.state === "error" ? execution.errors[0]?.line ?? null : null;
  const edges: ResizeEdge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

  return (
    <section
      className={["code-window", file.minimized ? "code-window--minimized" : ""].filter(Boolean).join(" ")}
      style={{ left: file.x, top: file.y, width: file.width, height: file.minimized ? 56 : file.height, zIndex: file.zIndex }}
      aria-label={`Code editor ${file.name}`}
      onPointerDown={() => onFocus(file.id)}
    >
      <div className="code-window__titlebar" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopPointer} onPointerCancel={stopPointer}>
        <div className="code-window__actions">
          <button
            className={["code-window__run", running ? "is-active" : ""].filter(Boolean).join(" ")}
            type="button"
            aria-label={running ? "Stop" : "Run"}
            title={running ? "Stop the program" : executionBusy ? "Another program is running" : "Run the program"}
            disabled={!running && executionBusy}
            onClick={() => (running ? onStop() : onRun(file.id, file.code))}
          >{running ? "■" : "▶"}</button>
          <button
            className="code-window__mode"
            type="button"
            title={blocks ? "Switch to Python script" : "Convert Python source to editable blocks"}
            onClick={() => {
              if (blocks) onChange(file.id, { code: serializeBlocks(blocks).split("\\n").slice(1).join("\\n") });
              else onChange(file.id, { code: serializeBlocks(parsePythonBlocks(file.code) ?? [{ kind: "code", name: "", args: file.code, children: [] }]) });
            }}
          >{blocks ? "Script" : "Blocks"}</button>
          <button className="code-window__step" type="button" aria-label="Step" title={state === "paused" ? "Run the next Game API call" : "Start and pause after each Game API call"} disabled={executionBusy && state !== "paused"} onClick={() => onStep(file.id, file.code)}>▷</button>
        </div>
        {renaming ? (
          <input className="code-window__filename-input" aria-label="Script name (Python identifier)" autoFocus value={draftName} onChange={event => setDraftName(event.target.value)} onBlur={finishRename} onKeyDown={event => { if (event.key === "Enter") finishRename(); if (event.key === "Escape") { setDraftName(file.name); setRenaming(false); } }} />
        ) : (
          <button className="code-window__filename" type="button" title="Rename script" onClick={() => { setDraftName(file.name); setRenaming(true); }}>{file.name}</button>
        )}
        <div className="code-window__window-actions">
          <button type="button" aria-label={file.minimized ? "Restore window" : "Minimize window"} title={file.minimized ? "Restore" : "Minimize"} onClick={() => onChange(file.id, { minimized: !file.minimized })}>{file.minimized ? "▢" : "—"}</button>
          <button type="button" aria-label="Close window" title="Close" onClick={() => onClose(file.id)}>×</button>
        </div>
      </div>
      {!file.minimized && <>
        <div className="code-window__editor">
          {blocks
            ? <BlockEditor blocks={blocks} apis={apis} errorLine={errorLine} onChange={code => onChange(file.id, { code })} />
            : <CodeEditor value={file.code} onChange={code => onChange(file.id, { code })} ariaLabel={`Python source code in ${file.name}`} apis={apis} manifest={manifest} errorLine={errorLine} />}
        </div>
        {execution?.message && (
          <div
            className={`code-window__status code-window__status--${state}`}
            role={state === "error" ? "alert" : "status"}
            title={execution.errors.map(error => error.line === null ? error.message : `Line ${error.line}: ${error.message}`).join("\n") || undefined}
          >
            {execution.message}
            {execution.errors.length > 1 && ` (+${execution.errors.length - 1} more)`}
          </div>
        )}
        {execution && execution.output.length > 0 && (
          <div className="code-window__console" aria-label="Python output">
            {execution.output.map((line, index) => <div key={index}>{line}</div>)}
          </div>
        )}
        <footer className="code-window__footer">
          <span>{file.code.split("\n").length} lines</span>
          <span>UTF-8 · Python</span>
          <span className={`code-window__runtime code-window__runtime--${pythonRuntime.status}`} role="status" title={pythonRuntime.error ?? undefined}>
            {pythonRuntime.status === "ready" && "Python ready"}
            {pythonRuntime.status === "loading" && "Python loading…"}
            {pythonRuntime.status === "not-loaded" && "Python not loaded"}
            {pythonRuntime.status === "error" && <>Python unavailable <button type="button" className="code-window__retry" onClick={onRetryPython}>Retry</button></>}
          </span>
          {execution && (execution.state === "running" || execution.actionsCompleted > 0) && <span title="Game API actions completed in this Run">Actions: {execution.actionsCompleted}</span>}
          {execution && execution.drones.some(drone => drone.id !== 0) && <span title="Active Drones on the farm">Drones: {execution.drones.length}</span>}
          <span className={`code-window__state code-window__state--${state}`}>{STATE_LABELS[state]}{execution ? ` · [${execution.position[0]}, ${execution.position[1]}]` : ""}</span>
        </footer>
        {edges.map(edge => <div key={edge} className={`code-window__resize code-window__resize--${edge}`} onPointerDown={startResize(edge)} onPointerMove={moveResize} onPointerUp={stopPointer} onPointerCancel={stopPointer} />)}
      </>}
    </section>
  );
}
