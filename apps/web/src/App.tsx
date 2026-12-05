import { useEffect, useRef, useState } from "react";
import FarmScene from "./components/FarmScene";
import CodeEditorWindow, { type EditorFile } from "./components/CodeEditorWindow";
import InfoWindow from "./components/InfoWindow";
import FarmFeatureLayer from "./components/FarmFeatureLayer";
import InventoryBar from "./components/InventoryBar";
import { ITEM_IDS } from "./game-core/index.ts";
import { useDroneRuntime } from "./hooks/useDroneRuntime";

const INITIAL_CODE = `# Verdant sandbox tour: automate every plant currently simulated.
# The farm starts with test resources and all research APIs enabled.

def go_to(x, y):
    while get_pos_x() < x:
        move(East)
    while get_pos_x() > x:
        move(West)
    while get_pos_y() < y:
        move(North)
    while get_pos_y() > y:
        move(South)

def grow_and_harvest():
    # Test mode: fertilizer is stocked so each crop can be grown on demand.
    use_item(Items.Fertilizer, 6)
    harvest()

# Grass -> Hay
go_to(0, 0)
if get_entity_type() == grass:
    use_item(Items.Fertilizer, 1)
    harvest()

# Bush -> Wood
go_to(1, 0)
plant(bush)
grow_and_harvest()

# Tree -> 5 Wood
go_to(2, 0)
plant(tree)
grow_and_harvest()

# Carrot -> Soil + Hay/Wood cost
go_to(0, 1)
till()
plant(carrot)
grow_and_harvest()

# Pumpkin -> Carrot cost
go_to(1, 1)
till()
plant(pumpkin)
grow_and_harvest()

# Sunflower -> Power
go_to(2, 1)
till()
plant(sunflower)
grow_and_harvest()

# Cactus -> Cactus resource
go_to(3, 1)
till()
plant(cactus)
grow_and_harvest()

# Bee system: three flower colours and a beehive.
go_to(4, 1)
till()
plant(flower.red)
go_to(5, 1)
till()
plant(flower.blue)
go_to(6, 1)
till()
plant(flower.yellow)
go_to(4, 0)
build(beehive)

# Exercise Python basics and Game API queries.
values = [1, 2, 3, 4]
squares = [value * value for value in values]
total = sum(squares)
average = total / len(squares)
print("Squares:", squares)
print("Sum / average:", total, average)
print("Farm:", get_world_size(), "x", get_world_size())
print("Inventory - Hay:", num_items(Items.Hay), "Wood:", num_items(Items.Wood))
print("Done: Grass, Bush, Tree, Carrot, Pumpkin, Sunflower and Cactus.")
`;

const INITIAL_FILES: EditorFile[] = [{
  id: "main", name: "main", code: INITIAL_CODE,
  x: 72, y: 76, width: 590, height: 420, minimized: false, zIndex: 1,
}];

export default function App() {
  const [files, setFiles] = useState(INITIAL_FILES);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const [farmFeatureOpen, setFarmFeatureOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const zIndex = useRef(1);
  const { snapshot, pythonRuntime, retryPython, farm, progression, apis, manifest, attachRenderer, run, step, stop, unlockNode } = useDroneRuntime();
  const [runFileId, setRunFileId] = useState<string | null>(null);
  const executionBusy = snapshot.state === "running" || snapshot.state === "loading" || snapshot.state === "paused";

  const modulesFor = (entryId: string) => Object.fromEntries(
    files
      .filter(file => file.id !== entryId && /^[A-Za-z_]\w*$/.test(file.name))
      .map(file => [file.name, file.code] as const),
  ) as Record<string, string>;

  const runFile = (id: string, source: string) => {
    setRunFileId(id);
    void run(source, modulesFor(id));
  };

  const stepFile = (id: string, source: string) => {
    if (snapshot.state === "paused") step();
    else { setRunFileId(id); step(source, modulesFor(id)); }
  };

  const updateFile = (id: string, patch: Partial<EditorFile>) => {
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (!/^[A-Za-z_]\\w*$/.test(name) || files.some(file => file.id !== id && file.name === name)) return;
      patch = { ...patch, name };
    }
    setFiles(current => current.map(file => file.id === id ? { ...file, ...patch } : file));
  };
  const focusFile = (id: string) => {
    zIndex.current += 1;
    updateFile(id, { zIndex: zIndex.current });
  };
  const addFile = () => {
    const id = `script-${Date.now()}`;
    zIndex.current += 1;
    setFiles(current => {
      const number = current.length + 1;
      const rect = document.querySelector(".workspace-layer")?.getBoundingClientRect();
      const viewportWidth = rect?.width ?? window.innerWidth;
      const viewportHeight = rect?.height ?? window.innerHeight;
      const offset = (current.length % 4) * 28;
      // Invert workspace translate/scale so the new window is centered in the visible camera viewport.
      const minX = (16 - pan.x) / scale;
      const minY = (16 - pan.y) / scale;
      const maxX = (viewportWidth - pan.x) / scale - 536;
      const maxY = (viewportHeight - pan.y) / scale - 376;
      const centeredX = (viewportWidth / 2 - pan.x) / scale - 260 + offset;
      const centeredY = (viewportHeight / 2 - pan.y) / scale - 180 + offset;
      const x = Math.max(minX, Math.min(centeredX, Math.max(minX, maxX)));
      const y = Math.max(minY, Math.min(centeredY, Math.max(minY, maxY)));
      return [...current, {
        id, name: `script${number}`, code: "# New helper script\n",
        x, y, width: 520, height: 360, minimized: false, zIndex: zIndex.current,
      }];
    });
  };
  const closeFile = (id: string) => {
    if (id === runFileId && executionBusy) stop();
    setFiles(current => current.filter(file => file.id !== id));
  };

  const onScenePan = (deltaX: number, deltaY: number) => {
    setPan(current => ({ x: current.x + deltaX, y: current.y + deltaY }));
  };
  const onSceneZoom = (factor: number, clientX: number, clientY: number) => {
    // Keep workspace scale proportional to the farm camera's full 4.5–100 distance range.
    const next = Math.max(0.05, Math.min(1.12, scale * factor));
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
        zIndex.current += 1;
        setFiles(current => {
          const number = current.length + 1;
          const rect = document.querySelector(".workspace-layer")?.getBoundingClientRect();
          const viewportWidth = rect?.width ?? window.innerWidth;
          const viewportHeight = rect?.height ?? window.innerHeight;
          const offset = (current.length % 4) * 28;
          const minX = (16 - pan.x) / scale;
          const minY = (16 - pan.y) / scale;
          const maxX = (viewportWidth - pan.x) / scale - 536;
          const maxY = (viewportHeight - pan.y) / scale - 376;
          const centeredX = (viewportWidth / 2 - pan.x) / scale - 260 + offset;
          const centeredY = (viewportHeight / 2 - pan.y) / scale - 180 + offset;
          const x = Math.max(minX, Math.min(centeredX, Math.max(minX, maxX)));
          const y = Math.max(minY, Math.min(centeredY, Math.max(minY, maxY)));
          return [...current, {
            id, name: `script${number}`, code: "# New helper script\n",
            x, y, width: 520, height: 360, minimized: false, zIndex: zIndex.current,
          }];
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pan, scale]);

  return (
    <main className="game-shell" aria-label="Verdant game">
      <section className="game-layer game-layer--world" aria-label="Farm world">
        <FarmScene farm={farm} onDroneRenderer={attachRenderer} onScenePan={onScenePan} onSceneZoom={onSceneZoom} />
      </section>
      {!farmFeatureOpen && <InventoryBar unlockedResources={ITEM_IDS} amounts={farm.inventory} />}
      {!farmFeatureOpen && <nav className="workspace-toolbar" aria-label="Workspace tools">
        <button className="workspace-toolbar__button" type="button" aria-label="New file" title="New file" onClick={addFile}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
        <button className={["workspace-toolbar__button", infoOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Information" title="Information" aria-expanded={infoOpen} onClick={() => setInfoOpen(current => !current)}><span className="workspace-toolbar__info-glyph" aria-hidden="true">i</span></button>
        <button className={["workspace-toolbar__button", farmFeatureOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Farm features" title="Farm features" aria-expanded={farmFeatureOpen} onClick={() => setFarmFeatureOpen(current => !current)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-9M12 15c-5 0-8-3-8-8 5 0 8 0 8 8ZM12 12c0-5 3-8 8-8 0 5-3 8-8 8Z" /></svg></button>
      </nav>}
      {infoOpen && <InfoWindow onClose={() => setInfoOpen(false)} onFocus={() => {}} />}
      <section className="workspace-layer" aria-label="Code workspace">
        <div className="workspace-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}>
          {files.map(file => <CodeEditorWindow key={file.id} file={file} scale={scale} execution={file.id === runFileId ? snapshot : null} apis={apis} manifest={manifest} pythonRuntime={pythonRuntime} onRetryPython={retryPython} executionBusy={executionBusy} onChange={updateFile} onClose={closeFile} onFocus={focusFile} onRun={runFile} onStop={stop} onStep={stepFile} />)}
        </div>
      </section>
      {farmFeatureOpen && <FarmFeatureLayer onClose={() => setFarmFeatureOpen(false)} progression={progression} onUnlock={unlockNode} />}
    </main>
  );
}
