# VERDANT — Layer Architecture

## Purpose

VERDANT separates the React/DOM interface, Babylon renderer, Python execution runtime, Game Core domain state and backend services. The Game Core must not depend on React or Babylon.js. The Python Worker must not own or directly mutate farm state.

## Current architecture

~~~text
React App / DOM workspace
  ├── FarmScene (Babylon.js)
  │     └── DroneRenderer adapter
  ├── CodeMirror / Block editor
  ├── Inventory and gameplay UI
  ├── Auth / player data / Fairy UI
  └── useDroneRuntime
        ├── PythonRuntimeController
        │     └── module Web Worker + Pyodide
        │           └── cooperative scheduler / drone tasks
        └── GameCore
              ├── GameApiRegistry
              ├── DroneController / DroneManager
              ├── FarmState
              └── ProgressionState

Browser ── REST ── FastAPI ── RAG ── Gemini
   ├── Supabase Auth
   └── Supabase PostgreSQL (RLS)
~~~

This is a responsibility map, not a claim that every module is a separate deployable service.

## Layer 0 — Farm world and rendering

**Status: implemented baseline; visual fidelity remains partial.**

- Component: \`apps/web/src/components/FarmScene.tsx\`.
- Renderer: Babylon.js 8.
- Farm bounds are defined in Game Core; the configured prototype world is 4×4.
- Scene renders tile ground surfaces, top caps, coordinate labels, lighting, shadows, drone and entity visuals.
- FarmScene consumes Game Core snapshots. Drone logical position remains in Game Core; Babylon animation is driven through the renderer adapter.

**Limitations:** some entity visuals are procedural/simple placeholder geometry; visual maturity is not a full biological growth simulation. Do not infer gameplay completeness from a type, registry entry or mesh.

## Layer 1 — Code workspace

**Status: implemented.**

- React/DOM workspace overlays the Babylon canvas.
- Script editor uses CodeMirror 6 for Python editing and completion.
- Block editor stores structured workspace data and produces executable source through editor integration.
- Multiple files/windows and workspace interactions are coordinated at app level.
- Run, Step and Stop controls connect to the runtime.

Editor windows are DOM elements, not Babylon meshes.

## Layer 2 — Python runtime and Game API bridge

**Status: implemented client-side runtime.**

- Pyodide runs in a module Web Worker.
- Runtime preload is reused; each Run receives a fresh Python namespace.
- The Worker sends Game API requests through the runtime protocol/RPC bridge.
- Game Core on the main thread validates and commits gameplay state.
- Cooperative scheduling supports multiple drone tasks; not every drone necessarily maps to a dedicated Worker.
- Stop, timeout, task cancellation and Worker recovery are implemented.
- SharedArrayBuffer/Atomics call paths require secure cross-origin isolation and correct COOP/COEP headers.

See [PYTHON_RUNTIME.md](PYTHON_RUNTIME.md).

## Layer 3 — Game Core and simulation

**Status: implemented gameplay foundation; not a complete TFWR reproduction or authoritative server.**

- API definitions live in \`game-core/api/definitions.ts\`; registration/metadata in GameApiRegistry.
- Game Core validates API existence, unlock state, arguments, target/entity rules and Run budget before state mutation.
- FarmState owns farm tiles, inventory, crop/entity state and feature-specific gameplay state.
- DroneManager/DroneController own logical drone state and spawned task handles.
- ProgressionState stores research/unlock state.
- World tick and execution accounting are separate concepts.

Some game systems are Verdant-specific additions; TFWR fidelity and uncertain values are tracked in [references/tfwr-verification.md](references/tfwr-verification.md).

## Layer 4 — Backend and platform services

**Status: implemented service foundation; not an authoritative gameplay platform.**

- FastAPI exposes health, authenticated user and Fairy knowledge/session endpoints.
- Supabase Auth supports Google OAuth; browser auth also supports guest play.
- Supabase PostgreSQL stores authenticated player state/scripts under RLS.
- Fairy uses in-process session history, keyword/BM25-style retrieval and Gemini generation.
- Fairy endpoints support guest or authenticated access; protected account endpoints require a valid token.

**Not implemented:** server-side gameplay simulation/replay, authoritative mission evaluator, anti-cheat score verification, leaderboard and shared Fairy session storage for multi-replica deployment.

## State ownership and trust boundaries

- **React/UI:** presentation, editor windows and user interaction.
- **Babylon/FarmScene:** rendering, camera and visual animation.
- **Python Worker:** interpreter, per-Run namespace, scheduler and RPC client.
- **Game Core:** authoritative state owner only within the current browser session; owns drone/farm/inventory/progression and validates Game API calls.
- **Supabase:** authenticated identity and durable account data protected by RLS.
- **FastAPI:** API/auth verification/Fairy services; does not verify client gameplay outcomes.

Never trust client inventory, unlocked nodes, run logs or scores as proof of competition completion. A Worker improves responsiveness but is not a security boundary against a determined player.
