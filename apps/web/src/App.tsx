import { useEffect, useRef, useState } from "react";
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
  const [activePanel, setActivePanel] = useState<"info" | "farm" | null>(null);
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

  const onScenePan = (deltaX: number, deltaY: number) => {
    setPan(current => ({ x: current.x + deltaX, y: current.y + deltaY }));
  };
  const onSceneZoom = (factor: number, clientX: number, clientY: number) => {
    const next = Math.max(0.5, Math.min(2, scale * factor));
    const rect = document.querySelector(".game-shell")?.getBoundingClientRect();
    if (!rect) return;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const ratio = next / scale;
    setPan(current => ({ x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio }));
    setScale(next);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        const id = `script-${Date.now()}`;
        setFiles(current => {
          const number = current.length + 1;
          zIndex.current += 1;
          return [...current, {
            id, name: `script${number}.py`, code: "# New helper script\n",
            x: 110 + (current.length % 5) * 34, y: 120 + (current.length % 5) * 30,
            width: 520, height: 360, minimized: false, zIndex: zIndex.current,
          }];
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <main className="game-shell" aria-label="Verdant game">
      <section className="game-layer game-layer--world" aria-label="Farm world">
        <FarmScene onScenePan={onScenePan} onSceneZoom={onSceneZoom} />
      </section>
      <nav className="workspace-toolbar" aria-label="Workspace tools">
        <button className="workspace-toolbar__button" type="button" aria-label="New file" title="New file" onClick={addFile}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
        <button className={["workspace-toolbar__button", activePanel === "info" ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Information" title="Information" aria-expanded={activePanel === "info"} onClick={() => setActivePanel(current => current === "info" ? null : "info")}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5h.01" /></svg></button>
        <button className={["workspace-toolbar__button", activePanel === "farm" ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Farm features" title="Farm features" aria-expanded={activePanel === "farm"} onClick={() => setActivePanel(current => current === "farm" ? null : "farm")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-9M12 15c-5 0-8-3-8-8 5 0 8 3 8 8ZM12 12c0-5 3-8 8-8 0 5-3 8-8 8Z" /></svg></button>
        {activePanel === "info" && <div className="workspace-toolbar__panel" role="dialog" aria-label="Workspace information"><strong>Workspace information</strong><p>Use + to create a Python file. Drag a window by its title bar, resize it from the edges, and use the mouse wheel to zoom the workspace.</p></div>}
        {activePanel === "farm" && <div className="workspace-toolbar__panel" role="dialog" aria-label="Farm features"><strong>Farm features</strong><ul><li><span>Crops</span><small>Coming soon</small></li><li><span>Inventory</span><small>Coming soon</small></li><li><span>Farm upgrades</span><small>Coming soon</small></li></ul></div>}
      </nav>
      <section className="workspace-layer" aria-label="Code workspace">
        <div className="workspace-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}>
          {files.map(file => <CodeEditorWindow key={file.id} file={file} scale={scale} onChange={updateFile} onClose={closeFile} onFocus={focusFile} />)}
        </div>
      </section>
    </main>
  );
}
