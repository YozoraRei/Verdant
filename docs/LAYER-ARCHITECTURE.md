# Verdant — Layer Architecture

## Purpose

The game screen separates the 3D farm renderer from the DOM-based programming workspace. The workspace has its own coordinate system and window manager; code windows must not be anchored to farm tiles or Babylon camera projection.

## Layer 0 — Farm World

**Status:** implemented visual baseline.

- React component: `apps/web/src/components/FarmScene.tsx`
- Rendering: Babylon.js 8
- Scene: 4×4 plots, coordinate labels, drone placeholder, lighting, shadows
- Camera: Z-up perspective `FreeCamera`
- Input: canvas pointer drag pans the farm camera; wheel zoom changes camera distance

Layer 0 owns the Babylon engine, scene, camera, canvas input handlers, render loop, and cleanup. It does not own editor window positions or workspace navigation.

**Scope boundary:** Layer 0 renders only; the drone's position and commands are owned by `game-core` and reach this layer through `DroneRenderer` (`adapters/babylon-drone-renderer.ts`). No crops, Python runtime, missions, or scoring.

## Layer 1 — Code Workspace

**Status:** workspace-first UI implementation.

- React component composition: `apps/web/src/App.tsx`
- Window component: `apps/web/src/components/CodeEditorWindow.tsx`
- Styling: `apps/web/src/styles/globals.css`
- Workspace pan and zoom are independent from the Babylon farm camera.
- Window positions and sizes are stored in workspace coordinates.
- Multiple Python files can be opened simultaneously.
- Windows support title-bar dragging, eight resize handles, focus ordering, minimize, close, and filename editing.
- Workspace navigation is always active and follows the same pointer-drag and wheel gestures as the Babylon farm camera.
- Dragging empty space pans the farm and all editor windows together; wheel zoom scales the farm camera and workspace together.
- The workspace toolbar is removed. Use Ctrl+N / Cmd+N to create a new Python file.
- The editor body is CodeMirror 6 (`components/CodeEditor.tsx`): Python-like highlighting, line numbers, 4-space indentation, undo/redo. It only edits and reports text.

### Drone control milestone (basic `move()` programs)

Run and Stop now execute a deliberately tiny command language, not Python:

```text
move("up") | move("down") | move("left") | move("right")   # one per line, blank lines and # comments allowed
```

Responsibilities (all game logic lives in `apps/web/src/game-core/`, which imports neither React nor Babylon):

| Part | Location | Role |
|---|---|---|
| Editor | `components/CodeEditor.tsx`, `CodeEditorWindow.tsx` | CodeMirror 6 text editing; Run/Stop buttons and status display |
| Parser | `game-core/commands/` | Strict line grammar → typed commands; whole program validated before anything moves; no `eval` |
| Drone state | `game-core/drone/` | Authoritative logical position (starts `[0,0]`), boundary check before applying a move, Manhattan return path (X to 0, then Y to 0) |
| Execution | `game-core/runtime/execution-controller.ts` | Sequential execution, states `idle/running/returning/completed/stopped/error`, Stop via `AbortSignal`, automatic return on boundary violation |
| Renderer adapter | `adapters/babylon-drone-renderer.ts` | Animates the existing drone mesh between tile centers (render-loop time, ~400 ms/tile); owns no game state |
| Wiring | `hooks/useDroneRuntime.ts`, `App.tsx` | Creates the controller once; React subscribes to its snapshot |

Coordinates: X is horizontal, Y is vertical (`up` = Y+1, `right` = X+1), Z is drone height and is unused by movement. Valid tiles come from `DEFAULT_FARM_BOUNDS` in `game-core/farm/farm-bounds.ts`, which `FarmScene` also uses to build the grid. Leaving the farm never moves the drone off-grid: the move is rejected, the drone animates back to `[0,0]` one tile at a time, the remaining commands are skipped, and the player sees a boundary warning. Stop keeps the drone at its current logical tile.

Not implemented: loops, variables, functions, conditionals, a Python runtime, Step/Pause, worker isolation, missions, persistence.

## Layer 2 and later

Python execution, game simulation, mission validation, persistence, Fairy, and server verification remain separate future layers. Their interfaces must be documented before implementation and must not leak Babylon objects into the game domain.
