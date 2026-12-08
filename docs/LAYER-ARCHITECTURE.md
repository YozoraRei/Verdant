# Verdant — Layer Architecture

## Purpose

Verdant separates the 3D renderer, DOM-based programming workspace, Python execution, and game-domain state. The game domain must not depend on React or Babylon.js; the Python Worker must not own or mutate authoritative farm state.

## Current architecture overview

```text
React App / DOM workspace
  ├── FarmScene (Babylon.js renderer)
  │     └── DroneRenderer adapter
  ├── CodeMirror editor windows
  ├── FarmFeatureLayer / InventoryBar
  └── useDroneRuntime
        ├── PythonRuntimeController
        │     ├── root module Worker + Pyodide
        │     └── spawned Drone Workers + Pyodide
        └── GameCore
              ├── GameApiRegistry
              ├── DroneManager / DroneControllers
              ├── shared FarmState
              └── ProgressionState
```

The diagram is a responsibility map, not a claim that each subsystem is a separate deployable service.

## Layer 0 — Farm World and rendering

**Status: implemented baseline with live FarmSnapshot rendering.**

- Component: `apps/web/src/components/FarmScene.tsx`.
- Renderer: Babylon.js 8.
- Farm bounds come from `DEFAULT_FARM_BOUNDS` in Game Core; the current configured world is 4×4.
- The scene renders soil blocks, grass/soil top caps, coordinate labels, lighting, shadows and the original Drone mesh and cloned meshes for spawned Drones.
- Farm snapshots are read by the scene and reflected in tile ground surfaces and entity placeholder meshes for Grass, Bush, Tree, Carrot, Pumpkin/dead pumpkin, Sunflower and Cactus.
- Each Drone's logical position is owned by Game Core and animated through its own `DroneRenderer` mesh.

**Limitations:** entity geometry is primitive and incomplete; immature entities are represented by simple scaling rather than proper growth stages. The dead-pumpkin branch currently uses the pumpkin material despite a dead material being declared. No final art asset pipeline or browser visual QA is recorded.

## Layer 1 — Code Workspace

**Status: implemented workspace and editor.**

- React/DOM workspace sits above the Babylon canvas.
- Multiple Python files/editor windows are supported.
- CodeMirror 6 provides Python language editing, line numbers, indentation and completion.
- Windows support drag, resize, focus ordering, minimize, close and filename editing.
- Workspace navigation and farm camera interactions are coordinated through the app's pan/zoom wiring; editor windows are not Babylon meshes.
- Run, Stop and Step controls are wired to the runtime; they are not presentation-only.

## Layer 2 — Python Runtime and Game API bridge

**Status: implemented client-side runtime.**

- Pyodide 314.0.8 runs in a root module Worker; each spawned Drone gets an independent Worker and interpreter.
- Runtime preload is started with the game lifecycle and reused across Runs.
- Each Run uses a fresh Python namespace; the interpreter and game-domain state persist across Runs.
- Python calls Game API functions through the Worker RPC bridge. Calls are handled by Game Core on the main thread. The original Drone waits for its action animation; child Drone actions commit against shared farm state and update their own rendered meshes.
- Run budgets, timeouts, Stop and Worker lifecycle are implemented.
- Synchronous-looking calls such as `move(North)` are backed by the RPC bridge and SharedArrayBuffer; the page and Worker need cross-origin isolation.

See [Python Runtime](PYTHON_RUNTIME.md) for lifecycle, validation order, resource limits, COOP/COEP and security constraints.

## Layer 3 — Game Core and farm simulation

**Status: implemented simulation foundation; not a complete game.**

- Game API definitions are centralized in `game-core/api/definitions.ts` and registered by `GameApiRegistry`.
- Game Core validates API existence, unlock state, arguments, entity/target rules and Run budget before committing state.
- DroneManager owns independent Drone controllers/handles; farm tiles, inventory, crop growth, water, fertilizer, harvest outcomes and research state remain shared in Game Core.
- FarmState models the currently implemented Grass, Bush, Tree, Carrot, Pumpkin, Sunflower and Cactus behaviors, including some entity-specific rules.
- Farm randomness is injectable for reproducible scenarios, but the current sandbox configuration uses the default random source.

**Limitations:** TFWR fidelity is partial; see [verification matrix](references/tfwr-verification.md). Some entities are represented in the type/namespace registry but their special gameplay systems are not simulated. Several base yields/cost details remain flagged as unverified.

## Layer 4 — Learning progression and platform services

**Status: not implemented as a player-ready system.**

- The research tree UI and state exist, but all nodes are initially unlocked in temporary sandbox mode and unlock calls bypass parent prerequisites.
- Research costs are display-only; no balanced player economy or lesson completion is connected.
- No mission/lesson authoring, task objectives or authoritative completion evaluator.
- No Fairy AI tutor.
- No account/authentication, backend persistence, server-side validation, achievements or leaderboard.

These are product MVP requirements, not current capabilities.

## State ownership and invariants

- **React/UI:** presentation, editor windows and user interaction.
- **Babylon/FarmScene:** rendering, camera, pointer interaction and visual animation only.
- **Python Workers:** one interpreter, namespace and RPC client per active Drone; no authoritative farm/game state.
- **Game Core:** owns the Drone fleet, shared farm, inventory, progression and API validation.
- **Backend (future):** must own or independently verify player identity, durable progress, mission completion and competitive scores.

Never trust client-side inventory, unlocked nodes, run logs or scores as proof of completion. A Worker protects UI responsiveness but is not a security boundary against a determined user.
