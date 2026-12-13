# Verdant

> Learn to think like a programmer by building and automating a living farm.

Verdant is a web-based educational programming game built around a farm simulation. Players write Python to control farm activities, solve progressively harder challenges, and automate repetitive work. **Fairy**, an AI learning companion, is a product goal; it is not implemented in the current application.

## Project goals

- Make programming concepts tangible through enjoyable farm gameplay.
- Introduce programming progressively: sequence, variables and data, loops, conditionals, functions and parameters, then algorithms and optimization.
- Provide contextual, hint-oriented AI tutoring through Fairy.
- Persist accounts, progress, program run history, achievements, and scores.
- Keep scoring and task completion authoritative on the server.

## MVP target

- One cohesive Programming Farm experience (not a portal of mini-games).
- A contextual programming progression guided by Fairy; no standalone Lesson/Mission subsystem.
- A player-facing code editor integrated with the farm scene.
- A documented Game API and bounded Python execution model.
- Fairy chatbot with programming help and game/task context.
- Registration, login, user profiles, saved progress, and verified play results.
- A basic leaderboard with server-verified scores.

The list above is the product target, not a claim that all items are implemented.

## Product principles

1. **Research before implementation** — inspect relevant public repositories and documentation, evaluate licenses and reuse constraints, then propose an approach before coding.
2. **New foundation** — build this repository as the primary project; treat older repositories as references only after inspection.
3. **MVP first** — finish one complete, coherent learning experience before expanding scope.
4. **AI as a tutor** — encourage reasoning with explanations and graduated hints rather than immediately giving complete solutions.
5. **Server-authoritative results** — never trust client-submitted scores or completion claims.
6. **Simple and maintainable** — choose the smallest architecture that satisfies the MVP requirements.
7. **Layered game UI** — keep the 3D world/rendering separate from DOM-based tools and overlays.

## Confirmed technology foundation

- **Web tooling:** Vite 7, React 19, TypeScript 5.9, pnpm workspaces.
- **3D rendering:** Babylon.js 8.
- **Editor:** CodeMirror 6.
- **Python:** Pyodide 314.0.8 in a module Web Worker.
- **Game domain:** Game API Registry, Game Core, farm state/simulation and research progression.
- **Build flow:** TypeScript typecheck, then Vite production build.
- **Development server:** Vite, launched from the repository root through `python main.py`.

See [Game Design Document](docs/GDD.md) for the product vision, gameplay loops, drone/workspace model, autonomous bee ecosystem and MVP scope. Technical details: [Technology Stack](docs/TECH-STACK.md), [Layer Architecture](docs/LAYER-ARCHITECTURE.md), [Python Runtime](docs/PYTHON_RUNTIME.md), and [Game API](docs/GAME_API.md).

## Historical implementation baseline on `main`

The current baseline is the implementation merged by [PR #5](https://github.com/YozoraRei/Verdant/pull/5), at merge commit `71e4e7a` (2026-12-01).

- **Farm World:** Babylon.js scene with a 32×32 farm grid, world-coordinate labels, drone renderer, camera, lighting and shadows. Farm snapshots are reflected in the scene through simple placeholder meshes for the currently simulated entities. These are not production art assets or growth animations.
- **Code Workspace:** DOM/React workspace with multiple CodeMirror 6 Python editor windows, file creation/renaming, drag/resize/minimize/close, workspace pan/zoom, Run/Stop/Step controls and registry-backed autocomplete.
- **Python Runtime:** real Python through Pyodide in a module Web Worker, background preload, synchronous-looking Game API calls, Stop/recovery lifecycle, per-Run namespace and execution budgets. The browser requires cross-origin isolation (COOP/COEP) for SharedArrayBuffer.
- **Game Core and farm simulation:** typed Game API registry, drone/farm/progression state, action sequencing and simulated crop/entity behavior. The implementation is a sandbox, not a finished player progression loop.
- **Sandbox configuration:** every research node is initially unlocked; unlock calls bypass parent prerequisites; the starting inventory is deliberately large. The default script is a manual crop/API tour.

### Important limitations

- Automated unit, integration and browser E2E tests were removed in the sandbox implementation merged by PR #5. The repository currently has no test files or test command in its package scripts.
- The default crop-tour program has not been confirmed by a browser smoke test in the current verification record.
- Farm entity visuals are primitive placeholder meshes; the dead-pumpkin render branch currently uses the normal pumpkin material.
- Lesson/mission authoring and completion validation are not implemented.
- Fairy AI, accounts, authentication, backend persistence, server-authoritative validation and leaderboard are not implemented.
- Research costs and player-facing progression are not balanced or enforced.
- Production hosting is not selected; deployment must provide the required COOP/COEP headers.

For the evidence-based gap analysis and priorities, see [Project Status & Gap Analysis](docs/PROJECT-STATUS-AND-GAP-ANALYSIS.md).

## Repository structure

```text
Verdant/
├── apps/
│   └── web/
│       ├── config/
│       ├── public/
│       └── src/
│           ├── App.tsx
│           ├── adapters/        # Babylon renderer adapters
│           ├── components/      # Farm scene, editor, HUD and research UI
│           ├── editor/          # Completion engine and Python vocabulary
│           ├── game-core/       # API, farm, drone, progression and runtime
│           ├── hooks/
│           └── workers/         # Pyodide worker
├── docs/
├── main.py
├── package.json
└── pnpm-workspace.yaml
```

## Development workflow

`Research → Analysis → Implementation → Verification → Documentation`

Before adopting a dependency, repository, architecture, or external asset, record why it fits the MVP and verify its license and reuse conditions. Proceed independently on documented requirements; pause only for missing credentials, irreversible production actions, or product decisions the source documents do not resolve. Do not claim a check passed unless it was actually run.

## Run from the repository root

Requirements: Python 3, Node.js 22+, and pnpm.

```bash
# Install dependencies (first run)
python main.py install

# Start the Vite development server
python main.py

# Typecheck, lint and production build
python main.py typecheck
pnpm test
python main.py lint
python main.py build

# Preview production output
python main.py start
```

The root launcher delegates to pnpm workspace scripts. It does not compile the project during `git pull`; Vite serves modules during development and produces optimized output only during a production build.

## Player and sandbox configurations

The normal application starts in Player Configuration with the free research root and 200 Hay. Research purchases enforce prerequisites and deduct resources. The starter editor script explains how to begin.\n\nFor development and feature exploration only, append `?sandbox=1` to the app URL to start with every research node unlocked and a large test inventory. The workspace labels this mode as `DEVELOPER SANDBOX`. Sandbox inventory and unlock state are not evidence of balanced player progression.

## License

No project license has been selected yet. Do not assume this repository or its contents are open source until a license is added.


## Active rework branch

The active implementation branch is `feature/gameplay-engine-rework`, based on `feature/multiple-drones`. It is not merged into `main`.

The rework now has a default Player Configuration (free research root, limited starting Hay and paid research unlocks), a separate opt-in Developer Sandbox (`?sandbox=1`), resource-backed research purchases, a player-first starter script, and a reduced active Game API that excludes future livestock systems. Autonomous bees, flowers, pollination and honey remain part of the intended farm ecosystem.

The branch also includes cooperative scheduler batching, per-task failure isolation, deterministic tick backlog handling, research cost queries and the unlock() API, Speed/Power action pacing, Grass yield progression, and expanded Game Core/progression/runtime/session tests. GitHub Actions has passed typecheck, unit tests, lint and production build on the tested branch head; browser E2E and release QA remain open.

See [Roadmap](docs/ROADMAP.md), [Project Status](docs/PROJECT-STATUS-AND-GAP-ANALYSIS.md), and [Game API](docs/GAME_API.md) for current scope and verification status.

## Player configuration and developer sandbox

The normal application starts in Player Configuration. To open the developer-only all-unlocked fixture, append `?sandbox=1` to the app URL. The workspace labels this mode explicitly. Do not use the sandbox inventory or unlock state as evidence of balanced player progression.
