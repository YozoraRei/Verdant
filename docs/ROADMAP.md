# Verdant — Roadmap & Milestone Plan

> Status: evolving implementation plan. The Layer 0 branch is the current visual baseline. Planned work below must not be read as completed functionality.

## Delivery approach

Work in small, reviewable commits on feature branches. Keep commits focused, use Conventional Commits, and run the relevant checks before merging. Preserve the current Layer 0 behavior while adding subsequent UI layers. See [Technology Stack](TECH-STACK.md) and [Layer Architecture](LAYER-ARCHITECTURE.md).

## Current implementation baseline

### Layer 0 — Farm World (visual baseline)

Implemented on `feat/layer-0-babylon-farm-scene`:
- Vite 7 + React 19 + TypeScript 5.9 application.
- Babylon.js 8 scene hosted by the React `FarmScene` component.
- 4×4 farm plot grid with world-coordinate labels.
- Z-up perspective camera, pointer-drag panning, and wheel zoom.
- Drone placeholder, lighting, and shadows.
- Scene/event-listener cleanup on component unmount.

Layer 0 is a rendering and camera-interaction foundation only. It does not yet contain the game engine, farm action rules, Python execution, missions, scoring, or persistence. Keep this scope unchanged while implementing Layer 1.

## Layer implementation sequence

### Layer 1 — Code Editor Window (in progress)

**Goal:** Add an independent DOM/React editor window above the Babylon canvas, anchored to a point in farm world-space. The first implementation is on `feat/layer-1-code-editor-window`.

**Implemented in the first slice**
- Typed `CameraBridge` with world-to-screen projection, ground-plane inverse projection, and camera-change subscriptions.
- DOM editor window with world-space anchor, title-bar drag, and eight resize handles.
- Editable Python sample with lightweight token coloring and presentation-only window controls.

**Remaining / verification**
- Verify pan/zoom tracking and pointer-event boundaries in a browser.
- Run typecheck, tests, lint, and production build.
- Consider a dedicated editor dependency if richer editing features are required.

**Deliverables**
- Overlay root with pass-through pointer behavior in empty areas; editor surface receives pointer events.
- Header with Stop, Pause/Run, `f1`, Minimize, and Close controls (visual only).
- Editable Python sample with monospace typography and basic syntax highlighting.
- World-space anchor projected into screen-space using the active Babylon camera.
- Camera-change synchronization for pan and zoom.
- Dragging the title bar updates the world-space anchor by inverse-projecting the pointer onto the farm ground plane.
- Edge/corner resize handles with min/max dimensions.
- No game execution or game-engine logic.

**Architecture constraint**
The camera and pan target remain private inside `FarmScene`; the Layer 1 branch exposes a narrow `CameraBridge` adapter. Keep that adapter narrow; do not move camera ownership into React UI or rewrite Layer 0 camera behavior.

**Acceptance criteria**
- Existing Layer 0 rendering and camera controls continue to work.
- Empty overlay space does not block canvas pan/zoom input.
- Interacting with the editor does not initiate canvas panning.
- Camera pan and zoom move the editor with its world anchor.
- The editor can be dragged without detaching from its world anchor.
- Resize is available on edges and corners and respects configured bounds.
- Header controls are visual only; no execution behavior is added.

**Planned commits**
1. `feat(layer-1): expose farm camera projection adapter` — implemented
2. `feat(editor): add world-anchored DOM editor window` — implemented
3. `feat(editor): add title-bar drag and resize interactions` — implemented
4. `test(editor): cover world projection and interaction boundaries` — pending

### Layer 2 — Editor/runtime integration (future)

**Goal:** Define and implement a bounded player-code execution lifecycle and typed bridge to the game domain.

**Deliverables to design before implementation**
- Select the editor dependency and exact package versions.
- Define the Python-facing farm API and typed command/event schema.
- Decide runtime placement, worker lifecycle, cancellation, time/step limits, and output limits.
- Define validation of messages crossing runtime boundaries.
- Keep execution separate from Babylon rendering and React components.

No runtime or game commands are included in Layer 1.

### Layer 3 — Farm simulation and missions (future)

**Goal:** Build a deterministic, testable game domain independent of the renderer.

**Deliverables**
- Farm state and action model.
- Validated commands and deterministic state transitions.
- Mission definitions, objectives, and completion evaluation.
- Tests for valid/invalid actions, edge cases, and resource limits.

The final command set and mission format must be derived from the approved learning design.

### Platform and progression (future)

**Goal:** Add accounts, persistence, learning progression, Fairy tutoring, and verified results.

**Deliverables**
- Application shell, registration/login, and player profile.
- Persistence for progress, run history, mission results, and achievements.
- Fairy chat with contextual, hint-first tutoring.
- Server-side result validation and leaderboard.
- End-to-end QA, accessibility, performance, security, and deployment documentation.

Backend framework, ORM, authentication, hosting, and database migration tooling remain open decisions. PostgreSQL remains a product-level candidate only if separately confirmed in the current architecture record.

## Scope guardrails

- Layer 1 must not implement or refactor game-engine logic.
- Do not convert the editor window into a Babylon mesh; it is DOM/React UI.
- Do not use viewport coordinates as the editor's persistent anchor.
- Do not allow the overlay's empty area to block canvas input.
- Do not infer execution capability from the presence of an editable code editor.
- Do not trust client-submitted score or mission-completion claims.
- Do not introduce dependencies without recording their purpose and checking compatibility/license.
- Keep the game domain independent of React and Babylon.js.

## Commit conventions

Use Conventional Commits:
- `feat:` user-facing capability
- `fix:` bug fix
- `docs:` documentation only
- `test:` tests only
- `refactor:` behavior-preserving restructuring
- `chore:` tooling or maintenance

Each commit should represent one coherent change, pass relevant checks, and update documentation when behavior or decisions change.
