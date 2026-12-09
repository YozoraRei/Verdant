import { useCallback, useEffect, useRef, useState } from "react";
import FarmScene from "./components/FarmScene";
import CodeEditorWindow, { type EditorFile } from "./components/CodeEditorWindow";
import InfoWindow from "./components/InfoWindow";
import FarmFeatureLayer from "./components/FarmFeatureLayer";
import InventoryBar from "./components/InventoryBar";
import { ITEM_IDS } from "./game-core/index.ts";
import { useDroneRuntime } from "./hooks/useDroneRuntime";

const INITIAL_CODE = String.raw`# Verdant multiple-drone showcase
# The farm is divided into 4x4 crop gardens, a 6x6 maze and five animal pens.
# The root Drone coordinates the phases; each worker runs as an independent Drone.

GARDEN_PATH = (
    (0,0),(1,0),(2,0),(2,1),(1,1),(0,1),(0,2),(0,3),
    (1,3),(1,2),(2,2),(2,3),(3,3),(3,2),(3,1),(3,0)
)
GARDEN_PATCHES = (
    (grass,bush,carrot,rice),
    (tree,pumpkin,sunflower,flower.red),
    (flower.blue,flower.yellow,cactus)
)
MAZE_SIZE = 6
MAZE_ORIGIN = (24,24)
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
        x = start_x + point[0]
        y = start_y + point[1]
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
    print("Garden Drone: planting eleven separate 4x4 crop gardens.")
    for patch_row,crops in enumerate(GARDEN_PATCHES):
        reverse = patch_row % 2 == 1
        columns = range(len(crops)-1,-1,-1) if reverse else range(len(crops))
        for order,column in enumerate(columns):
            start_x = column * 4
            garden_patch(start_x,patch_row*4,crops[column],reverse)
            if order < len(crops)-1:
                move(West if reverse else East)
        if patch_row < len(GARDEN_PATCHES)-1:
            for _ in range(4):
                move(North)
    print("Garden Drone: all 4x4 gardens are planted.")

def water_patch(start_x,start_y,reverse):
    path = tuple(reversed(GARDEN_PATH)) if reverse else GARDEN_PATH
    previous = None
    for index,point in enumerate(path):
        if previous is not None:
            move_between(point[0]-previous[0],point[1]-previous[1])
        use_item(Items.Water)
        if index == 0:
            use_item(Items.Fertilizer)
        previous = point

def water_and_fertilize():
    go_to(0,0)
    print("Care Drone: watering every garden plot and fertilizing one plot per crop type.")
    for patch_row,crops in enumerate(GARDEN_PATCHES):
        reverse = patch_row % 2 == 1
        columns = range(len(crops)-1,-1,-1) if reverse else range(len(crops))
        for order,column in enumerate(columns):
            start_x = column * 4 + (3 if reverse else 0)
            water_patch(start_x,patch_row*4,reverse)
            if order < len(crops)-1:
                move(West if reverse else East)
        if patch_row < len(GARDEN_PATCHES)-1:
            for _ in range(4):
                move(North)
    print("Care Drone: watering and fertilizer pass complete.")

def move_back(direction):
    if direction == North: return move(South)
    if direction == East: return move(West)
    if direction == South: return move(North)
    return move(East)

def solve_maze_dfs():
    target = measure()
    if target is None:
        print("DFS Drone: no active maze found.")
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
            if found: print("DFS Drone: collected the maze treasure.")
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

def turn_right(direction):
    if direction == North: return East
    if direction == East: return South
    if direction == South: return West
    return North

def turn_left(direction):
    if direction == North: return West
    if direction == West: return South
    if direction == South: return East
    return North

def turn_back(direction):
    if direction == North: return South
    if direction == South: return North
    if direction == East: return West
    return East

def solve_maze_wall_follower():
    target = measure()
    if target is None:
        print("Main Drone: no active maze found.")
        return False

    heading = North
    route = []
    found = False
    # Right-hand wall following is intentionally different from the child DFS.
    for _ in range(MAZE_SIZE * MAZE_SIZE * 8):
        if measure() is None:
            break
        if get_entity_type() == "treasure":
            found = harvest()
            if found:
                print("Main Drone: collected the maze treasure with wall following.")
            break

        choices = (turn_right(heading),heading,turn_left(heading),turn_back(heading))
        moved = False
        for direction in choices:
            if can_move(direction) and move(direction):
                heading = direction
                route.append(direction)
                moved = True
                break
        if not moved:
            break
    else:
        print("Main Drone: wall-following safety limit reached.")

    # Return to the maze entrance so follow-up workers spawn outside the maze.
    # If the Treasure was harvested, the maze has disappeared and this route is open.
    reverse = {North: South, East: West, South: North, West: East}
    for direction in reversed(route):
        move(reverse[direction])
    return found

def build_all_pens():
    print("Pen Drone: building five separate 4x4 animal pens.")
    for start_x,building,animal in PEN_CONFIGS:
        go_to(start_x,16)
        previous = None
        for index,point in enumerate(GARDEN_PATH):
            if previous is not None:
                move_between(point[0]-previous[0],point[1]-previous[1])
            build(building)
            if index == 0 or index == 8:
                add_animal(animal)
            previous = point
    print("Pen Drone: barns and henhouses are ready with two animals of each type.")

def butcher_all_species():
    print("Butcher Drone: processing one animal from each species.")
    for start_x,building,animal in PEN_CONFIGS:
        go_to(start_x,16)
        if butcher():
            print("Butcher Drone: processed",animal)
        else:
            print("Butcher Drone: no eligible",animal,"in this pen.")
    print("Butcher Drone: species processing pass complete.")

def stagger_one_action():
    # Give the previously spawned Drone one Game action to get underway.
    for direction in (East, North, West, South):
        if can_move(direction):
            move(direction)
            return

def main():
    if not num_unlocked(Unlocks.Megafarm):
        print("Unlock Megafarm to run the multiple-drone showcase.")
        return

    print("Phase 1: launch Garden and Pen workers in parallel.")
    garden_drone = spawn_drone(plant_all_gardens)
    if garden_drone is None:
        print("Drone capacity unavailable; Main Drone will plant the gardens.")
        go_to(0,0)
        plant_all_gardens()

    # One successful Game action separates the two spawn positions.
    stagger_one_action()
    pen_drone = spawn_drone(build_all_pens)
    if pen_drone is None:
        print("No Pen Drone slot available; Main Drone will build the pens later.")

    print("Phase 2: Main Drone creates and solves the maze while both workers run.")
    go_to(MAZE_ORIGIN[0],MAZE_ORIGIN[1])
    plant(bush)
    use_item(Items.Weird_Substance,MAZE_SIZE)
    solve_maze_wall_follower()

    # The solver retraces its route and exits west of the maze before new workers spawn.
    move(West)
    print("Phase 3: launch dependency workers as their prerequisite jobs finish.")
    care_drone = None
    if garden_drone is not None:
        if not has_finished(garden_drone):
            wait_for(garden_drone)
        care_drone = spawn_drone(water_and_fertilize)
    else:
        care_drone = spawn_drone(water_and_fertilize)

    if care_drone is None:
        print("No Care Drone slot available; Main Drone will water the gardens.")
        water_and_fertilize()

    if care_drone is not None:
        # Stay outside the maze and separate the Butcher Drone's spawn position.
        move(North)

    if pen_drone is not None:
        if not has_finished(pen_drone):
            wait_for(pen_drone)
    else:
        build_all_pens()

    butcher_drone = spawn_drone(butcher_all_species)
    if butcher_drone is None:
        print("No Butcher Drone slot available; Main Drone will process the animals.")
        butcher_all_species()

    if care_drone is not None:
        wait_for(care_drone)
    if butcher_drone is not None:
        wait_for(butcher_drone)

    print("Verdant multiple-drone showcase complete.")

if __name__ == "__main__":
    main()
`;

const INITIAL_FILES: EditorFile[] = [{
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
