import { useEffect, useRef, useState } from "react";
import FarmScene from "./components/FarmScene";
import CodeEditorWindow, { type EditorFile } from "./components/CodeEditorWindow";
import InfoWindow from "./components/InfoWindow";
import FarmFeatureLayer from "./components/FarmFeatureLayer";
import InventoryBar, { type InventoryResourceId } from "./components/InventoryBar";
import { useDroneRuntime } from "./hooks/useDroneRuntime";

const INITIAL_CODE = `# Fly the drone with move("up"), move("down"), move("left"), move("right")
move("up")
move("up")
move("right")
move("down")
move("left")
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

// These resources correspond to research branches currently marked as unlocked
// in the static research-tree prototype. Future unlock actions can update this list.
const INITIAL_UNLOCKED_RESOURCES: InventoryResourceId[] = [
  "hay",
  "wood",
  "carrot",
  "pumpkin",
  "cactus",
  "gold",
  "bone",
  "power",
  "water",
  "fertilizer",
  "weird-substance",
];

const INITIAL_INVENTORY: Partial<Record<InventoryResourceId, number>> = {
  hay: 1_234.56,
  wood: 12_345.67,
  carrot: 123_456.78,
  pumpkin: 1_234_567.89,
  cactus: 12_345_678.90,
  gold: 123_456_789.01,
  bone: 1_234_567_890.12,
  power: 12_345_678_901.23,
  water: 123_456_789_012.34,
  fertilizer: 234_567_890_123.45,
  "weird-substance": 345_678_901_234.56,
};

export default function App() {
  const [files, setFiles] = useState(INITIAL_FILES);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const [farmFeatureOpen, setFarmFeatureOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [unlockedResources] = useState<InventoryResourceId[]>(INITIAL_UNLOCKED_RESOURCES);
  const [inventoryAmounts] = useState(INITIAL_INVENTORY);
  const zIndex = useRef(1);
  const { snapshot, attachRenderer, run, stop } = useDroneRuntime();
  const [runFileId, setRunFileId] = useState<string | null>(null);
  const executionBusy = snapshot.state === "running" || snapshot.state === "returning";

  const runFile = (id: string, source: string) => {
    setRunFileId(id);
    void run(source);
  };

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
  const closeFile = (id: string) => {
    if (id === runFileId && executionBusy) stop();
    setFiles(current => current.filter(file => file.id !== id));
  };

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
        <FarmScene onDroneRenderer={attachRenderer} onScenePan={onScenePan} onSceneZoom={onSceneZoom} />
      </section>
      {!farmFeatureOpen && <InventoryBar unlockedResources={unlockedResources} amounts={inventoryAmounts} />}
      {!farmFeatureOpen && <nav className="workspace-toolbar" aria-label="Workspace tools">
        <button className="workspace-toolbar__button" type="button" aria-label="New file" title="New file" onClick={addFile}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
        <button className={["workspace-toolbar__button", infoOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Information" title="Information" aria-expanded={infoOpen} onClick={() => setInfoOpen(current => !current)}><span className="workspace-toolbar__info-glyph" aria-hidden="true">i</span></button>
        <button className={["workspace-toolbar__button", farmFeatureOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Farm features" title="Farm features" aria-expanded={farmFeatureOpen} onClick={() => setFarmFeatureOpen(current => !current)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-9M12 15c-5 0-8-3-8-8 5 0 8 3 8 8ZM12 12c0-5 3-8 8-8 0 5-3 8-8 8Z" /></svg></button>
      </nav>}
      {infoOpen && <InfoWindow onClose={() => setInfoOpen(false)} onFocus={() => {}} />}
      <section className="workspace-layer" aria-label="Code workspace">
        <div className="workspace-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}>
          {files.map(file => <CodeEditorWindow key={file.id} file={file} scale={scale} execution={file.id === runFileId ? snapshot : null} executionBusy={executionBusy} onChange={updateFile} onClose={closeFile} onFocus={focusFile} onRun={runFile} onStop={stop} />)}
        </div>
      </section>
      {farmFeatureOpen && <FarmFeatureLayer onClose={() => setFarmFeatureOpen(false)} />}
    </main>
  );
}
