# Verdant — Development Progress Report

**Reporting date:** 2026-11-29  
**Activity reviewed:** Latest 100 commits returned by GitHub, with visible activity concentrated on 2026-11-28; Pull Requests #1 and #2; current README and architecture documents.  
**Repository:** [YozoraRei/Verdant](https://github.com/YozoraRei/Verdant)  
**Branch reviewed:** `main`

> This report summarizes repository evidence. It distinguishes implemented UI/visual prototypes from planned gameplay/runtime capabilities. It is not a claim that the project has passed local or browser QA.

---

## 1. Executive summary

The latest development cycle made substantial progress in two connected areas:

1. **Farm Workspace and presentation:** the 3D farm scene, farm information/progression UI, research tree, and resource inventory presentation were iterated and refined.
2. **Layer 1 Code Workspace:** a multi-window, DOM-based Python editor workspace was added above the Babylon.js scene and merged through PR #2.

The repository also completed a foundational frontend direction change described by PR #1: from a Next.js shell to a Vite + React + TypeScript workspace while retaining Babylon.js for 3D rendering.

The project is now beyond a static planning/repository shell: it has a visible Layer 0 farm-world baseline and a first Layer 1 editor/workspace prototype. However, **Python execution, farm simulation, mission logic, persistence, Fairy tutoring, backend services, and server-side result verification are still future work** according to the current repository documentation.

## 2. Pull Request review

### PR #1 — Rework web foundation: Vite + React + Babylon.js

[Open PR #1](https://github.com/YozoraRei/Verdant/pull/1)

The PR description records a frontend foundation migration:

- Replaced the initial Next.js App Router shell with Vite, React, and TypeScript.
- Introduced a pnpm workspace at the repository root.
- Kept Babylon.js 8 as the 3D renderer and migrated the existing farm scene into the web application.
- Preserved the full-screen world/editor/HUD layering, farm plots, labels, drone placeholder, lighting, perspective camera, pan, and wheel zoom.
- Added root-level workflow scripts for typecheck, tests, lint, build, and preview, orchestrated through `main.py`.
- Removed Next.js configuration, dependencies, and App Router files.
- Recorded coordinate alignment for plot labels and the drone, plus Ctrl+R camera rotation around plot [0,0].

**Validation caveat recorded in the PR:** repository/branch wiring was reviewed, but local dependency installation, typecheck, lint, browser execution, and production build had not been run in that environment. The first pnpm install was expected to generate the workspace lockfile.

### PR #2 — Feat/layer 1 workspace editor

[Open PR #2](https://github.com/YozoraRei/Verdant/pull/2) · [Merge commit](https://github.com/YozoraRei/Verdant/commit/4af03216a1ed89056465e4fecb934611e7e2582a)

PR #2 was merged into `main` by the merge commit dated 2026-11-29 02:08 (+07:00).

The merged implementation and current documentation establish the first Layer 1 workspace slice:

- Multiple Python editor windows with editable source text.
- Create, rename, focus, drag, resize, minimize, and close editor windows.
- Workspace pan/zoom and window placement in workspace coordinates.
- Lightweight syntax coloring using a native textarea and synchronized presentation layer.
- A farm information window and farm feature/progression interface.
- A resource inventory bar populated from prototype/unlocked-resource data.
- Separation between the Babylon farm renderer and DOM-based workspace UI.

**Important boundary:** Run/Step are presentation controls only and remain disabled because no Python runtime is connected. The editor is not yet an executable IDE.

## 3. Development work grouped by feature

The following themes are based on commit subjects and selected commit diffs from the latest 100 commit records returned by GitHub.

### 3.1 Farm world and 3D presentation

Work included:

- Refinement of farm soil tile geometry, dimensions, colors, and surface details.
- Addition/refinement of side stones and grass/soil visual treatment.
- Iteration on fog, background blending, lighting direction, and shadow artifacts.
- Plot hover outline and fixes to plot picking/matching, including clearing hover state after dragging.
- Removal of unused drone mesh references and disabling unwanted drone shadows.
- Camera orientation and ground-plane coordinate adjustments.
- F12 world-axis debug overlay and movement of plot-coordinate labels into debug mode.

A notable technical change was the scene coordinate convention. The commit history shows experiments and corrections around Babylon's Y-up convention, followed by adoption of an XY ground plane with Z as the vertical axis. The current architecture documents describe the resulting scene as Z-up.

Representative commits:
- [Adopt XY ground plane with positive Z down across farm scene](https://github.com/YozoraRei/Verdant/commit/309e68310b8b370ab1001acf266571888ef2ce30)
- [Add F12 world-axis debug overlay](https://github.com/YozoraRei/Verdant/commit/43057d3db22fa000ac42d51e1f843fc2ddf519e1)
- [Add soil plot hover outline and disable drone shadows](https://github.com/YozoraRei/Verdant/commit/23dfc68d96bf6c1579360866846e76b9d7ed4ec7)
- [Refine farm tile geometry and remove incorrect fog](https://github.com/YozoraRei/Verdant/commit/b14d110dba22c3e38a3ecc2f5f10dff504a1b8d6)

### 3.2 Farm progression and research tree

The earlier farm progression window evolved into a larger research-tree presentation:

- Added an entry point from the Farm action and positioned the progression UI in the game workspace.
- Reorganized farm upgrades into progression tiers.
- Rebuilt the farm feature view as a full-screen research layer.
- Connected research-tree controls to workspace actions.
- Refined branch placement, node states, colors, spacing, and node proportions.
- Reworked connector routing into orthogonal child-connector buses.
- Improved full-tree fit on narrower screens.
- Added a complete-tree connectivity validation step.
- Packed the tree using a compact contour layout and restored node palette/card borders.

Representative commits:
- [Rebuild farm features as a research tree](https://github.com/YozoraRei/Verdant/commit/9eac2b9d99f052469644be6946a2955888aec3a5)
- [Refactor research tree layout and orthogonal routing](https://github.com/YozoraRei/Verdant/commit/484ca5c9664e9cc88276edeb5fc77e8894acee2a)
- [Validate complete research tree connectivity](https://github.com/YozoraRei/Verdant/commit/e4292b58efc0bf34f89a7269c6ee8eb55a1ec75d)
- [Pack research tree using compact contour layout](https://github.com/YozoraRei/Verdant/commit/f2c7d82f44532b5928ff141f99e79f02ee439266)

### 3.3 Inventory and resource presentation

The latest commits introduced and refined a compact farm resource inventory bar:

- Added a compact resource inventory component.
- Rendered resources that are marked as unlocked in the current prototype data.
- Styled the inventory bar and adjusted its background treatment.
- Updated resource icons and number formatting.
- Formatted values to two decimal places and fixed trailing-zero trimming.
- Prevented accidental text selection in the inventory bar.

Representative commits:
- [Add compact resource inventory bar](https://github.com/YozoraRei/Verdant/commit/42fda93ef1b882c5b03122612ad01808e5c8148c)
- [Render unlocked resource inventory in farm workspace](https://github.com/YozoraRei/Verdant/commit/0b4e67bf7bedeaa8b6370e818e17551e60e7690e)
- [Update inventory resource icons and number formatting](https://github.com/YozoraRei/Verdant/commit/45069ffff90a88de722a8fbdd3ab0b4c54ee6037)
- [Fix trailing-zero trimming in inventory amounts](https://github.com/YozoraRei/Verdant/commit/027b5afe7ba931f70e92240c25315d3af2eb4a9a)

**Prototype limitation:** current README/code evidence describes initial unlocked-resource and inventory amounts as static sample data. This should not be interpreted as a persistent or server-backed inventory system.

### 3.4 Layer 1 editor and workspace interactions

The current editor implementation supports a first useful workspace interaction loop:

- Start with a sample `main.py` editor window.
- Create additional Python files from the workspace.
- Edit source text with basic syntax coloring and Tab indentation.
- Rename files and manage multiple windows.
- Drag windows, resize from edges/corners, minimize, close, and bring windows to focus.
- Navigate the workspace with pan/zoom while retaining a separate workspace coordinate model.
- Keep the DOM editor layer separate from Babylon meshes and farm-domain logic.

The editor currently uses a native textarea with a syntax-coloring layer. CodeMirror is not installed. This is a lightweight editor prototype, not a full IDE.

Representative evidence:
- [Add persistent workspace quick actions](https://github.com/YozoraRei/Verdant/commit/03782793d82e15e89144d0b94ae15de3d9c81317)
- [Merge Layer 1 workspace editor](https://github.com/YozoraRei/Verdant/commit/4af03216a1ed89056465e4fecb934611e7e2582a)

## 4. Current technical baseline

The repository currently documents the following confirmed frontend foundation:

| Area | Current choice |
|---|---|
| Web tooling | Vite 7 |
| UI framework | React 19 |
| Language | TypeScript 5.9 |
| 3D rendering | Babylon.js 8 |
| Workspace/package manager | pnpm 10 workspaces |
| Runtime requirement | Node.js 22+ |
| Root workflow launcher | Python 3 via `main.py` |

### Layer status

| Layer / system | Status | Notes |
|---|---|---|
| Layer 0 — Farm World | Visual baseline implemented | 2×2 plots, coordinate labels, drone placeholder, lighting, camera pan/zoom |
| Layer 1 — Code Workspace | First UI slice merged | Multi-window editor and workspace interactions; no code execution |
| Layer 2 — Runtime integration | Planned | Python runtime, worker lifecycle, bounded execution, command/event contract |
| Layer 3 — Farm simulation and missions | Planned | Deterministic farm state, validated actions, mission objectives and evaluation |
| Platform and progression | Planned | Accounts, persistence, Fairy tutoring, verified results, leaderboard |

## 5. Outstanding work and risks

The following are the most important gaps indicated by the current roadmap and architecture documents.

### Immediate verification

1. Install dependencies from the repository root and confirm the workspace lockfile is in the expected state.
2. Run typecheck, tests, lint, and production build on the current `main`.
3. Perform browser QA for editor drag/resize, focus ordering, filename editing, pan/zoom behavior, pointer-event boundaries, and narrow viewport layout.
4. Verify the farm scene still behaves correctly after Layer 1 integration and camera/coordinate refinements.
5. Add automated tests for editor interactions and camera/workspace boundaries; the roadmap still lists editor test coverage as pending.

### Product and architecture decisions

1. Define the Python-facing farm API and typed command/event contract before connecting execution to the editor.
2. Decide runtime placement, worker lifecycle, cancellation, step/time limits, output limits, and validation of messages crossing runtime boundaries.
3. Keep execution isolated from React UI and Babylon rendering.
4. Define deterministic farm state transitions and mission validation independently from the renderer.
5. Design server-authoritative verification before implementing scores, progress claims, or leaderboard submissions.
6. Decide backend/API hosting, authentication, ORM, persistence, and database migration tooling.
7. Decide whether the native textarea prototype is sufficient for the next milestone or whether a reviewed editor dependency such as CodeMirror 6 is justified.

### Scope and security reminders

- An editable Python window does not mean Python execution is implemented.
- Do not treat client-side command logs or submitted scores as authoritative.
- Keep game-domain logic independent from React and Babylon.js.
- No project license has been selected in the current README; do not assume repository contents are open source.

## 6. Recommended next milestone

**Recommended milestone: Layer 1 stabilization and Layer 2 design approval.**

Suggested order:

1. Freeze the current Layer 0 + Layer 1 behavior and complete local/browser verification.
2. Add automated tests for editor-window state and workspace interaction boundaries.
3. Write and review a short Layer 2 technical proposal covering the Python runtime, worker isolation, execution limits, and typed command/event interface.
4. Only after approval, implement the runtime adapter without moving game logic into React components or Babylon scene code.

This order reduces the risk of coupling an experimental editor UI directly to an unreviewed execution engine.

## 7. Review scope and source links

- Repository: https://github.com/YozoraRei/Verdant
- PR #1 — Vite + React + Babylon.js foundation: https://github.com/YozoraRei/Verdant/pull/1
- PR #2 — Layer 1 workspace editor: https://github.com/YozoraRei/Verdant/pull/2
- README: https://github.com/YozoraRei/Verdant/blob/main/README.md
- Technology stack: https://github.com/YozoraRei/Verdant/blob/main/docs/TECH-STACK.md
- Layer architecture: https://github.com/YozoraRei/Verdant/blob/main/docs/LAYER-ARCHITECTURE.md
- Roadmap: https://github.com/YozoraRei/Verdant/blob/main/docs/ROADMAP.md

**Coverage note:** the commit analysis uses the latest 100 commit records returned by GitHub at the time of review, rather than asserting that every historical commit in the repository was exhaustively inspected. PR #1's description and PR #2's merge commit were reviewed; the report preserves validation caveats recorded in repository documentation.
