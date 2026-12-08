import { useCallback, useEffect, useRef, useState } from "react";
import FarmScene from "./components/FarmScene";
import CodeEditorWindow, { type EditorFile } from "./components/CodeEditorWindow";
import InfoWindow from "./components/InfoWindow";
import FarmFeatureLayer from "./components/FarmFeatureLayer";
import InventoryBar from "./components/InventoryBar";
import { ITEM_IDS } from "./game-core/index.ts";
import { useDroneRuntime } from "./hooks/useDroneRuntime";

const INITIAL_CODE = "# Verdant farm showcase\n# Build 4x4 animal areas from individual 1x1 plots; plant crops and trees too.\ndef go_to(x, y):\n    while get_pos_x() < x: move(East)\n    while get_pos_x() > x: move(West)\n    while get_pos_y() < y: move(North)\n    while get_pos_y() > y: move(South)\n\ndef prepare_soil():\n    if get_ground_type() != Grounds.Soil: till()\n\ndef prepare_water():\n    if get_ground_type() != Grounds.Water: puddle()\n\ndef plant_showcase():\n    crops = [(0,10,carrot,False),(1,10,pumpkin,False),(2,10,rice,True),\n             (3,10,sunflower,False),(4,10,cactus,False),(5,10,flower.red,False),\n             (6,10,flower.blue,False),(7,10,flower.yellow,False),\n             (8,10,tree,False),(9,10,bush,False)]\n    for x,y,crop,needs_water in crops:\n        go_to(x,y)\n        if needs_water: prepare_water()\n        elif crop != bush: prepare_soil()\n        plant(crop)\n    go_to(11,10)\n    build(beehive)\n\ndef build_animal_area(start_x,start_y,building,animal):\n    # Every build() places one plot. A 4x4 area is sixteen separate calls.\n    go_to(start_x,start_y)\n    for row in range(4):\n        if row % 2 == 0:\n            for col in range(4):\n                if row == 0: prepare_water()\n                build(building)\n                # Start with a compatible pair and keep spare room for offspring.\n                if (row == 0 and col == 3) or (row == 1 and col == 1): add_animal(animal)\n                if col < 3: move(East)\n        else:\n            for col in range(4):\n                build(building)\n                if (row == 0 and col == 3) or (row == 1 and col == 1): add_animal(animal)\n                if col < 3: move(West)\n        if row < 3: move(North)\n\ndef main():\n    # Multiple-drone smoke test: both Drones start together and move independently.\n    if num_unlocked(Unlocks.Megafarm):\n        child = spawn_drone(go_to, 5, 10)\n        go_to(10, 5)\n        if child is not None:\n            wait_for(child)\n        print(\"Multiple-drone test finished. Main Drone: (10, 5); child Drone: (5, 10).\")\n    else:\n        print(\"Unlock Megafarm to run the multiple-drone test.\")\n    plant_showcase()\n    build_animal_area(0,0,barn,cow)\n    build_animal_area(5,0,barn,sheep)\n    build_animal_area(10,0,barn,pig)\n    build_animal_area(0,5,henhouse,chicken)\n    build_animal_area(5,5,henhouse,duck)\n    print(\"Plant showcase includes crops, trees, flowers and a beehive.\")\n    print(\"Each animal pen has four starting puddle plots for drinking water.\")\n    print(\"Five 4x4 animal areas are built from individual 1x1 plots.\")\n    print(\"Shared fences disappear only between adjacent plots occupied by the same species.\")\n\nif __name__ == \"__main__\":\n    main()\n";

const INITIAL_FILES: EditorFile[] = [{
  id: "main", name: "main", code: INITIAL_CODE,
  x: 72, y: 76, width: 590, height: 420, minimized: false, zIndex: 1,
}, {
  id: "maze", name: "maze", code: "# Verdant maze showcase\n# First generate a maze directly on the untouched grass farm.\n# Then clear the farm and generate a second maze from the clean state.\n\nMAZE_BEFORE_CLEAR = 6\nMAZE_AFTER_CLEAR = 8\n\ndef create_maze(size):\n    # A Bush is the seed tile for Weird Substance.\n    go_to(0, 0)\n    plant(bush)\n    use_item(Items.Weird_Substance, size)\n\ndef go_to(x, y):\n    while get_pos_x() < x:\n        move(East)\n    while get_pos_x() > x:\n        move(West)\n    while get_pos_y() < y:\n        move(North)\n    while get_pos_y() > y:\n        move(South)\n\ndef main():\n    print(\"Phase 1: generate a maze on the farm before clear().\")\n    create_maze(MAZE_BEFORE_CLEAR)\n\n    # Walk a short route where possible so the first maze is visible and testable.\n    for direction in (East, North, East, East, South, West, North, North):\n        if can_move(direction):\n            move(direction)\n\n    print(\"Phase 2: clear the farm, then generate a new maze.\")\n    clear()\n    create_maze(MAZE_AFTER_CLEAR)\n    print(\"Second maze generated on the cleared farm.\")\n\nif __name__ == \"__main__\":\n    main()\n",
  x: 700, y: 120, width: 590, height: 420, minimized: false, zIndex: 2,
}, {
  id: "butcher", name: "butcher", code: `# Butcher one random adult animal from the pen.
# Eight connected Barn plots hold up to three animals.
def go_to(x, y):
    while get_pos_x() < x: move(East)
    while get_pos_x() > x: move(West)
    while get_pos_y() < y: move(North)
    while get_pos_y() > y: move(South)

def build_pen():
    go_to(0, 0)
    for row in range(2):
        if row == 0:
            for col in range(4):
                build(barn)
                if col < 3: move(East)
        else:
            for col in range(4):
                build(barn)
                if col < 3: move(West)
        if row == 0: move(North)

def main():
    build_pen()
    # Fill three of the pen's three available animal slots.
    for x in range(3):
        go_to(x, 0)
        add_animal(cow)

    go_to(0, 0)
    if butcher():
        print("One random cow was delivered to the slaughterhouse.")
        print("Eligible animals reproduce automatically when food, space and cooldown allow.")
    else:
        print("Butchering failed: check that the pen has animals and meat storage.")

if __name__ == "__main__":
    main()
`,
  x: 350, y: 300, width: 590, height: 420, minimized: false, zIndex: 3,
}];

export default function App() {
  const [files, setFiles] = useState(INITIAL_FILES);
  const [workspaceTransform, setWorkspaceTransform] = useState({ x: 0, y: 0, scale: 1 });
  const workspaceTransformRef = useRef(workspaceTransform);
  const [farmFeatureOpen, setFarmFeatureOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const zIndex = useRef(1);
  const { snapshot, pythonRuntime, retryPython, farm, farmState, progression, apis, manifest, attachRenderer, run, step, stop, unlockNode } = useDroneRuntime();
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
      if (!/^[A-Za-z_]\w*$/.test(name) || files.some(file => file.id !== id && file.name === name)) return;
      patch = { ...patch, name };
    }
    setFiles(current => current.map(file => file.id === id ? { ...file, ...patch } : file));
  };
  const focusFile = (id: string) => {
    zIndex.current += 1;
    updateFile(id, { zIndex: zIndex.current });
  };
  const createFile = useCallback(() => {
    const id = `script-${Date.now()}`;
    zIndex.current += 1;
    setFiles(current => {
      const rect = document.querySelector(".workspace-layer")?.getBoundingClientRect();
      const viewportWidth = rect?.width ?? window.innerWidth;
      const viewportHeight = rect?.height ?? window.innerHeight;
      const transform = workspaceTransformRef.current;
      const number = current.length + 1;
      const offset = (current.length % 4) * 28;
      const minX = (16 - transform.x) / transform.scale;
      const minY = (16 - transform.y) / transform.scale;
      const maxX = (viewportWidth - transform.x) / transform.scale - 536;
      const maxY = (viewportHeight - transform.y) / transform.scale - 376;
      const centeredX = (viewportWidth / 2 - transform.x) / transform.scale - 260 + offset;
      const centeredY = (viewportHeight / 2 - transform.y) / transform.scale - 180 + offset;
      const x = Math.max(minX, Math.min(centeredX, Math.max(minX, maxX)));
      const y = Math.max(minY, Math.min(centeredY, Math.max(minY, maxY)));
      return [...current, {
        id, name: `script${number}`, code: "# New helper script\n",
        x, y, width: 520, height: 360, minimized: false, zIndex: zIndex.current,
      }];
    });
  }, []);
  const closeFile = (id: string) => {
    if (id === runFileId && executionBusy) stop();
    setFiles(current => current.filter(file => file.id !== id));
  };

  const commitWorkspaceTransform = (next: typeof workspaceTransform) => {
    workspaceTransformRef.current = next;
    setWorkspaceTransform(next);
  };
  const onScenePan = (deltaX: number, deltaY: number) => {
    const current = workspaceTransformRef.current;
    commitWorkspaceTransform({ ...current, x: current.x + deltaX, y: current.y + deltaY });
  };
  const onSceneZoom = (factor: number, anchorClientX: number, anchorClientY: number) => {
    const current = workspaceTransformRef.current;
    const nextScale = Math.max(0.05, Math.min(1.12, current.scale * factor));
    const rect = document.querySelector(".game-shell")?.getBoundingClientRect();
    if (!rect) return;

    // Use the screen position of Babylon's camera target as the shared zoom pivot.
    const anchorX = anchorClientX - rect.left;
    const anchorY = anchorClientY - rect.top;
    const ratio = nextScale / current.scale;
    commitWorkspaceTransform({
      scale: nextScale,
      x: anchorX - (anchorX - current.x) * ratio,
      y: anchorY - (anchorY - current.y) * ratio,
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        createFile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createFile]);

  return (
    <main className="game-shell" aria-label="Verdant game">
      <section className="game-layer game-layer--world" aria-label="Farm world">
        <FarmScene farm={farm} farmState={farmState} drones={snapshot.drones} onDroneRenderer={attachRenderer} onScenePan={onScenePan} onSceneZoom={onSceneZoom} />
      </section>
      {!farmFeatureOpen && <nav className="workspace-toolbar" aria-label="Workspace tools">
        <button className="workspace-toolbar__button" type="button" aria-label="New file" title="New file" onClick={createFile}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
        <button className={["workspace-toolbar__button", infoOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Information" title="Information" aria-expanded={infoOpen} onClick={() => setInfoOpen(current => !current)}><span className="workspace-toolbar__info-glyph" aria-hidden="true">i</span></button>
        <button className={["workspace-toolbar__button", farmFeatureOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Farm features" title="Farm features" aria-expanded={farmFeatureOpen} onClick={() => setFarmFeatureOpen(current => !current)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-9M12 15c-5 0-8-3-8-8 5 0 8 0 8 8ZM12 12c0-5 3-8 8-8 0 5-3 8-8 8Z" /></svg></button>
      </nav>}
      {infoOpen && <InfoWindow onClose={() => setInfoOpen(false)} onFocus={() => {}} />}
      <InventoryBar amounts={farm.inventory} />
      <section className="workspace-layer" aria-label="Code workspace">
        <div className="workspace-world" style={{ transform: `translate(${workspaceTransform.x}px, ${workspaceTransform.y}px) scale(${workspaceTransform.scale})` }}>
          {files.map(file => <CodeEditorWindow key={file.id} file={file} scale={workspaceTransform.scale} execution={file.id === runFileId ? snapshot : null} apis={apis} manifest={manifest} pythonRuntime={pythonRuntime} onRetryPython={retryPython} executionBusy={executionBusy} onChange={updateFile} onClose={closeFile} onFocus={focusFile} onRun={runFile} onStop={stop} onStep={stepFile} />)}
        </div>
      </section>
      {farmFeatureOpen && <FarmFeatureLayer onClose={() => setFarmFeatureOpen(false)} progression={progression} onUnlock={unlockNode} />}
    </main>
  );
}
