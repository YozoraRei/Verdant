# Verdant — Technology Stack & Frontend Architecture

> This document records the technology that is present in the current repository and separates it from planned choices. A dependency being discussed or planned does not mean it has been installed or approved.

## 1. Current confirmed frontend stack

| Area | Current choice | Evidence / responsibility |
|---|---|---|
| Web tooling and dev server | Vite 7 | `apps/web/vite.config.ts`; development and production bundling |
| UI framework | React 19 | `apps/web`; UI composition |
| Language | TypeScript 5.9 | Frontend source and type checking |
| 3D engine | Babylon.js 8 | `@babylonjs/core`; farm scene, camera, meshes, materials, lighting |
| Workspace/package manager | pnpm 10 workspaces | Root `package.json` and `pnpm-workspace.yaml` |
| Runtime requirement | Node.js 22+ | Root `package.json` |
| Local launcher | Python 3 | Root `main.py` delegates to pnpm scripts |

The repository is a Vite + React application. Next.js is not the current web framework.

## 2. Current application layout

```text
apps/
  web/
    index.html
    vite.config.ts
    package.json
    src/
      main.tsx
      App.tsx
      components/
        FarmScene.tsx
      styles/
        globals.css
packages/                 # workspace area; future shared packages
docs/
main.py
package.json
pnpm-workspace.yaml
```

The actual source tree may grow as features are implemented. Keep the Babylon scene and future game-domain logic independent from UI-specific concerns.

## 3. Layer 0 — Farm World (implemented baseline)

Layer 0 currently renders the farm world using Babylon.js inside the React component `FarmScene`.

### Current scene facts

- A 2×2 grid of plots is generated.
- Each plot is positioned using a world-space `[x, y]` coordinate convention; labels display the same coordinate mapping.
- The scene uses a Z-up world convention (`camera.upVector = (0, 0, 1)`).
- The camera is a Babylon.js `FreeCamera` in perspective mode.
- Pointer dragging on the canvas pans the camera target across the ground plane.
- The mouse wheel zooms by changing camera distance, bounded by minimum and maximum distances.
- The scene includes a drone placeholder, lights, and a shadow generator.
- The scene owns its Babylon engine lifecycle and disposes listeners, scene, and engine on React effect cleanup.

### Explicit non-goals of current Layer 0

Layer 0 is not yet a gameplay engine. It does not implement farm actions, crop state, a command interpreter, Python execution, mission validation, scoring, or persistence. Layer 1 work must not silently add or refactor these systems.

## 4. Layer 1 — Code Editor Window (first implementation)

Layer 1 is a React/DOM interface rendered above the Babylon canvas. It is not a Babylon mesh and must not require changing Layer 0 gameplay behavior.

### Rendering and input boundary

- The overlay root covers the game viewport and uses `pointer-events: none`.
- The editor window and its interactive descendants use `pointer-events: auto`.
- Empty overlay space therefore remains available to the underlying canvas for camera interaction.
- The editor window is positioned in screen pixels, but its authoritative anchor is stored in world coordinates.
- On camera changes, project the world anchor through the active Babylon camera and update the DOM window position.
- Do not persist `clientX`/`clientY` as the editor's world position.

### World-to-screen projection

Use Babylon's camera/view/projection matrices and the engine render dimensions to project a world-space anchor (for example, a point on the farm's ground plane) into canvas screen coordinates. Convert canvas-local coordinates to page/overlay coordinates using the canvas bounding rectangle, accounting for CSS scaling and device pixel ratio.

For drag, convert the pointer's screen position back to a ray using the same camera and viewport, then intersect that ray with the chosen anchor plane (initially the farm ground plane). Store the resulting world-space point. This keeps the window attached to the world when the camera pans or zooms.

### Required camera integration contract

The current `FarmScene` keeps its camera and mutable pan target inside its effect; it does not currently expose a public camera-change API. Layer 1 integration will need a small, explicit bridge from the scene to the overlay, such as:
- a callback/ref exposing the active scene, camera, canvas rectangle, and a camera-changed notification; or
- a typed projection adapter that exposes `worldToScreen`, `screenToWorldOnPlane`, and camera-change subscription methods.

Choose the smallest bridge during Layer 1 implementation. Do not duplicate camera state in React or infer camera movement from arbitrary DOM events. The current Layer 0 branch should remain unchanged while documenting this integration requirement.

### Window interaction and visual scope

- Header: Stop and Pause/Run visual controls, tab label (initially `f1`), Minimize, and Close. These controls are presentation-only in the first pass.
- Editor body: editable Python sample in a monospace editor with basic syntax coloring.
- Drag: title-bar drag updates the world-space anchor.
- Resize: edge and corner handles with sensible minimum and maximum dimensions.
- Minimize/Close: UI state only; no execution lifecycle is implied.

### Editor technology status

The current `apps/web/package.json` does not include CodeMirror. The first implementation uses a native textarea with a synchronized syntax-coloring layer for comments, strings, keywords, built-ins, and numbers. This is a lightweight editor prototype, not a full IDE; CodeMirror 6 remains a candidate if richer editing capabilities are needed.

## 5. Planned game/runtime technologies — not implemented by Layer 0

The following are product-level requirements or future design areas, not current repository capabilities:

- Python-facing farm programming API and runtime.
- Worker-based execution, cancellation, and resource limits.
- Typed command/event contracts between runtime and game domain.
- Deterministic farm simulation and mission validation.
- Backend/API, authentication, persistence, and PostgreSQL integration.
- Server-side verification of progress, scores, and achievements.

Do not treat browser execution or a client-submitted command log as authoritative proof of mission completion. The server-side verification design remains a separate architecture decision.

## 6. Development and quality commands

Run from the repository root:

```bash
python main.py install
python main.py
python main.py typecheck
python main.py test
python main.py lint
python main.py build
python main.py start
```

The current web package scripts use Vite, TypeScript, Node's test runner, and ESLint. Run the relevant checks after each implementation change.

## 7. Decision status

### Confirmed and present
- Vite 7, React 19, TypeScript 5.9
- Babylon.js 8
- pnpm 10 workspaces
- Node.js 22+
- Python launcher for repository scripts

### Planned for Layer 1
- DOM/React overlay above Babylon canvas
- World-space anchored editor window
- Camera projection and inverse-projection bridge
- Drag and resize interactions
- CodeMirror 6 or another explicitly reviewed editor dependency

### Not selected / not implemented
- Python runtime and worker design
- Game command protocol and final game-core architecture
- Backend/API hosting, ORM, authentication, and database migrations
- Server-side result verification protocol
- Deployment and hosting platform
