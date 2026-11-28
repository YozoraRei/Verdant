import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import FarmScene from "./components/FarmScene";
import CodeEditorWindow, { type EditorFile } from "./components/CodeEditorWindow";

const INITIAL_CODE = `# Automate your farm
while True:
    for x in range(2):
        for y in range(2):
            move_to(x, y)
            if can_harvest():
                harvest()
`;

const INITIAL_FILES: EditorFile[] = [{
  id: "main",
  name: "main.py",
  code: INITIAL_CODE,
  x: 72,
  y: 76,
  width: 590,
  height: 420,
  minimized: false,
  zIndex: 1,
}];

export default function App() {
  const [files, setFiles] = useState(INITIAL_FILES);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const [panMode, setPanMode] = useState(false);
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const zIndex = useRef(1);

  const updateFile = (id: string, patch: Partial<EditorFile>) => {
    setFiles(current => current.map(file => file.id === id ? { ...file, ...patch } : file));
  };
  const focusFile = (id: string) => {
    zIndex.current += 1;
    updateFile(id, { zIndex: zIndex.current });
  };
  const addFile = () => {
    const id = `script-${Date.now()}`;
    const number = files.length + 1;
    zIndex.current += 1;
    setFiles(current => [...current, {
      id,
      name: `script${number}.py`,
      code: "# New helper script\n",
      x: 110 + (current.length % 5) * 34,
      y: 120 + (current.length % 5) * 30,
      width: 520,
      height: 360,
      minimized: false,
      zIndex: zIndex.current,
    }]);
  };
  const closeFile = (id: string) => setFiles(current => current.filter(file => file.id !== id));

  const startWorkspacePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!panMode || event.button !== 0 || event.target !== event.currentTarget) return;
    drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveWorkspacePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setPan({
      x: drag.current.panX + event.clientX - drag.current.x,
      y: drag.current.panY + event.clientY - drag.current.y,
    });
  };
  const stopWorkspacePan = () => { drag.current = null; };
  const zoomWorkspace = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!panMode) return;
    event.preventDefault();
    const next = Math.max(0.65, Math.min(1.5, scale * Math.exp(-event.deltaY * 0.001)));
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const ratio = next / scale;
    setPan({ x: px - (px - pan.x) * ratio, y: py - (py - pan.y) * ratio });
    setScale(next);
  };

  return (
    <main className="game-shell" aria-label="Verdant game">
      <section className="game-layer game-layer--world" aria-label="Farm world">
        <FarmScene />
      </section>
      <section className={`workspace-layer ${panMode ? "workspace-layer--pan-mode" : ""}`} aria-label="Code workspace">
        <div
          className="workspace-pan-surface"
          onPointerDown={startWorkspacePan}
          onPointerMove={moveWorkspacePan}
          onPointerUp={stopWorkspacePan}
          onPointerCancel={stopWorkspacePan}
          onWheel={zoomWorkspace}
        />
        <div className="workspace-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}>
          {files.map(file => <CodeEditorWindow key={file.id} file={file} scale={scale} onChange={updateFile} onClose={closeFile} onFocus={focusFile} />)}
        </div>
      </section>
      <nav className="workspace-toolbar" aria-label="Workspace tools">
        <div className="workspace-toolbar__brand"><span className="workspace-toolbar__mark">V</span><strong>VERDANT</strong><span>WORKSPACE</span></div>
        <div className="workspace-toolbar__actions">
          <button type="button" onClick={addFile}>＋ New file</button>
          <button type="button" className={panMode ? "is-active" : ""} onClick={() => setPanMode(value => !value)}>{panMode ? "✓ Move workspace" : "↔ Move workspace"}</button>
          <span className="workspace-toolbar__zoom">{Math.round(scale * 100)}%</span>
        </div>
      </nav>
      {files.length === 0 && <div className="workspace-empty"><strong>No open files</strong><span>Create a Python file to start working.</span><button type="button" onClick={addFile}>＋ New file</button></div>}
      <div className="workspace-hint">{panMode ? "Drag empty space to move · Scroll to zoom" : "Drag windows to arrange · Enable Move workspace to pan and zoom"}</div>
    </main>
  );
}
