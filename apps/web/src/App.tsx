import { useCallback, useEffect, useRef, useState } from "react";
import FarmScene from "./components/FarmScene";
import CodeEditorWindow, { type EditorFile } from "./components/CodeEditorWindow";
import InfoWindow from "./components/InfoWindow";
import FarmFeatureLayer from "./components/FarmFeatureLayer";
import InventoryBar from "./components/InventoryBar";
import { ITEM_IDS } from "./game-core/index.ts";
import { useDroneRuntime } from "./hooks/useDroneRuntime";

const INITIAL_CODE = String.raw`# Verdant cooperative multi-drone showcase
# Garden/Care follow the same serpentine route with a one-plot starting gap.
# The 8x8 maze is on the east side of the farm; pen butchering is gated per pen.

GARDEN_PATH = (
    (0,0),(1,0),(2,0),(2,1),(1,1),(0,1),(0,2),(0,3),
    (1,3),(1,2),(2,2),(2,3),(3,3),(3,2),(3,1),(3,0)
)
GARDEN_PATCHES = (
    (grass,bush,carrot,rice),
    (tree,pumpkin,sunflower,flower.red),
    (flower.blue,flower.yellow,cactus)
)
MAZE_SIZE = 8
MAZE_ORIGIN = (24,8)
PEN_CONFIGS = (
    (0,barn,cow),
    (5,barn,sheep),
    (10,barn,pig),
    (15,henhouse,chicken),
    (20,henhouse,duck)
)

def move_between(dx,dy):
    if dx > 0: move(East)
    elif dx < 0: move(West)
    elif dy > 0: move(North)
    elif dy < 0: move(South)

def go_to(x,y):
    while get_pos_x() < x: move(East)
    while get_pos_x() > x: move(West)
    while get_pos_y() < y: move(North)
    while get_pos_y() > y: move(South)

def garden_patch(start_x,start_y,crop,reverse):
    path = tuple(reversed(GARDEN_PATH)) if reverse else GARDEN_PATH
    previous = None
    for point in path:
        if previous is not None:
            move_between(point[0]-previous[0],point[1]-previous[1])
        ground = get_ground_type()
        if crop == grass:
            if ground == Grounds.Water:
                till()
                ground = get_ground_type()
            if ground != Grounds.Grassland:
                till()
        elif crop == rice:
            if ground != Grounds.Water:
                puddle()
        elif crop in (bush,tree):
            if ground == Grounds.Water:
                till()
        elif ground != Grounds.Soil:
            till()
        plant(crop)
        previous = point

def plant_all_gardens():
    print("Garden Drone: planting eleven 4x4 gardens.")
    for patch_row,crops in enumerate(GARDEN_PATCHES):
        reverse = patch_row % 2 == 1
        columns = range(len(crops)-1,-1,-1) if reverse else range(len(crops))
        for order,column in enumerate(columns):
            garden_patch(column*4,patch_row*4,crops[column],reverse)
            if order < len(crops)-1:
                move(West if reverse else East)
        if patch_row < len(GARDEN_PATCHES)-1:
            for _ in range(4): move(North)
    print("Garden Drone: planting pass complete.")

def garden_route():
    route = []
    for patch_row,crops in enumerate(GARDEN_PATCHES):
        reverse = patch_row % 2 == 1
        columns = range(len(crops)-1,-1,-1) if reverse else range(len(crops))
        for column in columns:
            path = tuple(reversed(GARDEN_PATH)) if reverse else GARDEN_PATH
            for index,point in enumerate(path):
                route.append((column*4+point[0],patch_row*4+point[1],True,index==0))
        if patch_row < len(GARDEN_PATCHES)-1:
            last_x,last_y,_,_ = route[-1]
            for offset in range(1,4):
                route.append((last_x,last_y+offset,False,False))
    return route

def wait_for_garden_route_index(garden_handle,route,target_index):
    if garden_handle is None:
        return True
    while not has_finished(garden_handle):
        x = get_drone_pos_x(garden_handle)
        y = get_drone_pos_y(garden_handle)
        current_index = -1
        for index,point in enumerate(route):
            if point[0] == x and point[1] == y:
                current_index = index
                break
        if current_index >= target_index:
            return True
    return True

def water_and_fertilize(garden_handle=None):
    # Care starts on the first plot. Before watering it, it waits until Garden
    # has advanced to the next route coordinate, preserving a one-plot lead.
    go_to(0,0)
    print("Care Drone: following Garden one plot behind.")
    route = garden_route()
    current_x,current_y = 0,0
    for index,(x,y,is_plot,fertilize) in enumerate(route):
        if (x,y) != (current_x,current_y):
            dx,dy = x-current_x,y-current_y
            direction = East if dx > 0 else West if dx < 0 else North if dy > 0 else South
            if not wait_for_garden_route_index(garden_handle,route,index):
                return
            move(direction)
            current_x,current_y = x,y
        if is_plot:
            if index+1 < len(route):
                next_x,next_y = route[index+1][0],route[index+1][1]
                if not wait_for_garden_route_index(garden_handle,route,index+1):
                    return
            use_item(Items.Water)
            if fertilize:
                use_item(Items.Fertilizer)
    print("Care Drone: watering and fertilizer pass complete.")

def move_back(direction):
    if direction == North: return move(South)
    if direction == East: return move(West)
    if direction == South: return move(North)
    return move(East)

def solve_maze_dfs():
    target = measure()
    if target is None:
        print("Maze Drone: no active maze found.")
        return False
    start = (get_pos_x(),get_pos_y())
    directions = (North,East,South,West)
    visited = {start}
    stack = [[start[0],start[1],0,None]]
    while stack:
        if measure() is None:
            return False
        x,y,next_index,entered_by = stack[-1]
        if x == target[0] and y == target[1] and get_entity_type() == "treasure":
            found = harvest()
            if found: print("Maze Drone: collected the treasure.")
            return found
        if next_index >= 4:
            stack.pop()
            if stack and not move_back(entered_by):
                return False
            continue
        direction = directions[next_index]
        stack[-1][2] += 1
        if not can_move(direction):
            continue
        if direction == North: next_position = (x,y+1)
        elif direction == East: next_position = (x+1,y)
        elif direction == South: next_position = (x,y-1)
        else: next_position = (x-1,y)
        if next_position in visited:
            continue
        if not move(direction):
            if measure() is None: return False
            continue
        visited.add(next_position)
        stack.append([next_position[0],next_position[1],0,direction])
    return False

def build_one_pen(start_x,building,animal):
    go_to(start_x,16)
    previous = None
    for point in GARDEN_PATH:
        if previous is not None:
            move_between(point[0]-previous[0],point[1]-previous[1])
        build(building)
        previous = point
    go_to(start_x,16)
    capacity = get_pen_capacity()
    for _ in range(capacity):
        add_animal(animal)
    print("Pen ready:",animal,"population",get_pen_population(),"capacity",get_pen_capacity())

def build_all_pens():
    print("Pen Drone: building and filling five independent pens.")
    for start_x,building,animal in PEN_CONFIGS:
        build_one_pen(start_x,building,animal)
    print("Pen Drone: all pens are full.")

def butcher_when_each_pen_is_full(pen_handle):
    print("Butcher Drone: waiting for each pen independently.")
    for start_x,building,animal in PEN_CONFIGS:
        go_to(start_x,16)
        while get_pen_capacity() == 0 or get_pen_population() < get_pen_capacity():
            if has_finished(pen_handle):
                break
        if get_pen_capacity() > 0 and get_pen_population() == get_pen_capacity():
            if butcher():
                print("Butcher Drone: processed one",animal,"from its full pen.")
            else:
                print("Butcher Drone: butcher unavailable for",animal)
        else:
            print("Butcher Drone: pen did not reach capacity for",animal)
    print("Butcher Drone: per-pen processing pass complete.")

def wait_for_garden_lead(handle):
    # The root stays on (0,0). Garden's first successful move puts it at (1,0).
    while (get_drone_pos_x(handle) == 0 or get_drone_pos_y(handle) != 0) and not has_finished(handle):
        pass
    return not has_finished(handle) and get_drone_pos_x(handle) == 1 and get_drone_pos_y(handle) == 0

def main():
    if not num_unlocked(Unlocks.Megafarm):
        print("Unlock Megafarm to run the multiple-drone showcase.")
        return

    print("Phase 1: Garden starts; Care joins one plot behind.")
    garden_drone = spawn_drone(plant_all_gardens)
    care_drone = None
    if garden_drone is not None:
        if wait_for_garden_lead(garden_drone):
            care_drone = spawn_drone(water_and_fertilize,garden_drone)
        else:
            print("Garden did not establish the one-plot lead; Care will run after it.")
    else:
        print("No Garden Drone slot; Main Drone will plant the gardens.")

    print("Phase 2: start the Pen and per-pen Butcher workers when slots permit.")
    pen_drone = spawn_drone(build_all_pens)
    butcher_drone = None
    if pen_drone is not None:
        butcher_drone = spawn_drone(butcher_when_each_pen_is_full,pen_drone)

    print("Phase 3: create the larger maze east of the farm.")
    go_to(MAZE_ORIGIN[0],MAZE_ORIGIN[1])
    plant(bush)
    use_item(Items.Weird_Substance,MAZE_SIZE)
    # Start the maze solver immediately after maze creation, independent of all other branches.
    maze_drone = spawn_drone(solve_maze_dfs)
    if maze_drone is None:
        print("No Maze Drone slot; Main Drone will solve the maze.")
        solve_maze_dfs()

    if maze_drone is not None:
        wait_for(maze_drone)

    # Fallback scheduling for the current Worker-per-Drone capacity. The target shared
    # scheduler supports eight total logical Drones; the legacy runtime remains capped lower.
    if garden_drone is None:
        go_to(0,0)
        plant_all_gardens()
    elif care_drone is None:
        wait_for(garden_drone)
        go_to(0,0)
        water_and_fertilize(None)

    if pen_drone is None:
        build_all_pens()
    if butcher_drone is None:
        if garden_drone is not None and not has_finished(garden_drone):
            wait_for(garden_drone)
        if care_drone is not None and not has_finished(care_drone):
            wait_for(care_drone)
        if pen_drone is not None:
            butcher_drone = spawn_drone(butcher_when_each_pen_is_full,pen_drone)
        if butcher_drone is None:
            if pen_drone is not None:
                butcher_when_each_pen_is_full(pen_drone)
            else:
                print("Butcher fallback skipped: no Pen Drone handle.")

    if garden_drone is not None and not has_finished(garden_drone):
        wait_for(garden_drone)
    if care_drone is not None and not has_finished(care_drone):
        wait_for(care_drone)
    if pen_drone is not None and not has_finished(pen_drone):
        wait_for(pen_drone)
    if butcher_drone is not None and not has_finished(butcher_drone):
        wait_for(butcher_drone)
    print("Verdant multiple-drone showcase complete.")

if __name__ == "__main__":
    main()
`;S: EditorFile[] = [{
  id: "main", name: "main", code: INITIAL_CODE,
  x: 48, y: 64, width: 760, height: 1120, minimized: false, zIndex: 1,
}, {
  id: "maze", name: "maze", code: "# Verdant maze showcase\n# First generate a maze directly on the untouched grass farm.\n# Then clear the farm and generate a second maze from the clean state.\n\nMAZE_BEFORE_CLEAR = 6\nMAZE_AFTER_CLEAR = 8\n\ndef create_maze(size):\n    # A Bush is the seed tile for Weird Substance.\n    go_to(0, 0)\n    plant(bush)\n    use_item(Items.Weird_Substance, size)\n\ndef go_to(x, y):\n    while get_pos_x() < x:\n        move(East)\n    while get_pos_x() > x:\n        move(West)\n    while get_pos_y() < y:\n        move(North)\n    while get_pos_y() > y:\n        move(South)\n\ndef main():\n    print(\"Phase 1: generate a maze on the farm before clear().\")\n    create_maze(MAZE_BEFORE_CLEAR)\n\n    # Walk a short route where possible so the first maze is visible and testable.\n    for direction in (East, North, East, East, South, West, North, North):\n        if can_move(direction):\n            move(direction)\n\n    print(\"Phase 2: clear the farm, then generate a new maze.\")\n    clear()\n    create_maze(MAZE_AFTER_CLEAR)\n    print(\"Second maze generated on the cleared farm.\")\n\nif __name__ == \"__main__\":\n    main()\n",
  x: 840, y: 64, width: 760, height: 1120, minimized: false, zIndex: 2,
}, {
  id: "maze-multi", name: "maze_multi", code: "# Multiple-drone maze solver\n# Create an 8x8 maze, then let two Drones explore it in parallel.\n# Both use DFS, but start with different direction priorities.\n\nMAZE_SIZE = 8\n\ndef go_to(x, y):\n    while get_pos_x() < x: move(East)\n    while get_pos_x() > x: move(West)\n    while get_pos_y() < y: move(North)\n    while get_pos_y() > y: move(South)\n\ndef move_back(direction):\n    if direction == North:\n        return move(South)\n    if direction == East:\n        return move(West)\n    if direction == South:\n        return move(North)\n    return move(East)\n\ndef solve_maze(strategy):\n    # measure() returns the absolute Treasure coordinate while inside the maze.\n    target = measure()\n    if target is None:\n        print(\"Drone: no active maze found.\")\n        return False\n\n    start = (get_pos_x(), get_pos_y())\n    if strategy == 0:\n        directions = (North, East, South, West)\n    else:\n        # The child prefers East first; the main Drone prefers North first.\n        directions = (East, North, South, West)\n\n    # Each Drone owns its own DFS stack and visited set.\n    # A stack entry is [x, y, next_direction_index, direction_used_to_enter].\n    visited = {start}\n    stack = [[start[0], start[1], 0, None]]\n\n    while stack:\n        # If the other Drone already collected the Treasure, the maze is gone.\n        if measure() is None:\n            return False\n\n        x, y, next_index, entered_by = stack[-1]\n        if x == target[0] and y == target[1]:\n            if get_entity_type() == \"treasure\":\n                if harvest():\n                    print(\"Drone\", strategy, \"collected the Treasure!\")\n                    return True\n            return False\n\n        if next_index >= 4:\n            stack.pop()\n            if stack and not move_back(entered_by):\n                return False\n            continue\n\n        direction = directions[next_index]\n        stack[-1][2] += 1\n\n        if not can_move(direction):\n            continue\n\n        if direction == North:\n            next_position = (x, y + 1)\n        elif direction == East:\n            next_position = (x + 1, y)\n        elif direction == South:\n            next_position = (x, y - 1)\n        else:\n            next_position = (x - 1, y)\n\n        if next_position in visited:\n            continue\n\n        if not move(direction):\n            if measure() is None:\n                return False\n            continue\n\n        visited.add(next_position)\n        stack.append([next_position[0], next_position[1], 0, direction])\n\n    return False\n\ndef main():\n    # The Bush is the maze seed. Weird Substance consumes MAZE_SIZE units.\n    go_to(0, 0)\n    plant(bush)\n    use_item(Items.Weird_Substance, MAZE_SIZE)\n\n    print(\"Maze generated. Spawning the second Drone...\")\n    child = spawn_drone(solve_maze, 1)\n\n    # The main Drone explores with the opposite direction priority.\n    main_found = solve_maze(0)\n\n    if child is not None:\n        child_found = wait_for(child)\n    else:\n        child_found = False\n\n    if main_found or child_found:\n        print(\"Maze solved. Gold is shared in the farm inventory.\")\n    else:\n        print(\"No Drone collected the Treasure. Check the maze and unlocks.\")\n\nif __name__ == \"__main__\":\n    main()\n",
  x: 840, y: 1240, width: 760, height: 1120, minimized: false, zIndex: 4,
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
  x: 48, y: 1240, width: 760, height: 1120, minimized: false, zIndex: 3,
}];

export default function App() {
  const [files, setFiles] = useState(INITIAL_FILES);
  const [workspaceTransform, setWorkspaceTransform] = useState({ x: 0, y: 0, scale: 0.35 });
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
      const maxX = (viewportWidth - transform.x) / transform.scale - 696;
      const maxY = (viewportHeight - transform.y) / transform.scale - 976;
      const centeredX = (viewportWidth / 2 - transform.x) / transform.scale - 340 + offset;
      const centeredY = (viewportHeight / 2 - transform.y) / transform.scale - 480 + offset;
      const x = Math.max(minX, Math.min(centeredX, Math.max(minX, maxX)));
      const y = Math.max(minY, Math.min(centeredY, Math.max(minY, maxY)));
      return [...current, {
        id, name: `script${number}`, code: "# New helper script\n",
        x, y, width: 680, height: 960, minimized: false, zIndex: zIndex.current,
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
