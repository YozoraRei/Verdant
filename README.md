# Verdant

> Learn to think like a programmer by building and automating a living farm.

Verdant is a web-based educational game that teaches programming through a farm simulation. Players will write code to control farm activities, solve progressively harder challenges, and automate repetitive work. **Fairy**, an AI learning companion, is intended to explain concepts, interpret errors, and offer contextual hints without replacing the player's problem-solving.

## Project goals

- Make programming concepts tangible through enjoyable farm gameplay.
- Introduce programming progressively: sequence, variables and data, loops, conditionals, functions and parameters, then algorithms and optimization.
- Provide contextual, hint-oriented AI tutoring through Fairy.
- Persist accounts, progress, program run history, achievements, and scores.
- Keep scoring and task completion authoritative on the server.

## MVP scope

- One cohesive Programming Farm experience (not a portal of mini-games).
- Approximately 10–15 progressive learning missions.
- A player-facing code editor integrated with the farm scene.
- A documented, restricted game API and bounded execution model; runtime implementation and final security boundary require a separate decision.
- Fairy chatbot with programming help and game/task context.
- Registration, login, user profiles, saved progress, and verified play results.
- A basic leaderboard with server-verified scores.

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
- **Build flow:** TypeScript typecheck, then Vite production build.
- **Development server:** Vite, launched from the repository root through `python main.py`.

The frontend uses React for interface composition and Babylon.js for the 3D farm world. The Layer 1 workspace uses DOM-based editor windows built on CodeMirror 6. Player code is real Python executed by Pyodide in a Web Worker (see [Python Runtime](docs/PYTHON_RUNTIME.md) and [Game API](docs/GAME_API.md)). See [Technology Stack](docs/TECH-STACK.md) and [Layer Architecture](docs/LAYER-ARCHITECTURE.md).

## Current implementation status

- **Layer 0 — Farm World:** a Babylon.js farm scene with a 4×4 plot grid, world-coordinate labels, a drone placeholder, lighting, shadows, and a perspective camera. The camera supports pointer-drag panning and wheel zoom. This layer is a visual/world interaction foundation, not a completed game engine.
- **Layer 1 — Code Workspace:** workspace-first DOM UI with independent workspace coordinates, pan/zoom mode, multiple Python editor windows (CodeMirror 6), file creation/renaming, drag/resize/minimize/close, Run/Stop/Step controls, and Game API autocomplete.
- **Python runtime and Game Core:** real Python executes through Pyodide in a Web Worker. Game Core validates Game API calls, manages drone/farm/progression state, and waits for action animations. The farm simulation and progressive Game API unlocks are implemented; lesson/missions, server-authoritative validation, and persistent saves remain separate milestones.

## Repository structure

```text
Verdant/
├── apps/
│   └── web/
│       ├── index.html
│       ├── vite.config.ts
│       └── src/
│           ├── main.tsx
│           ├── App.tsx
│           ├── adapters/        # Babylon drone renderer
│           ├── components/
│           │   ├── FarmScene.tsx
│           │   ├── CodeEditor.tsx
│           │   └── CodeEditorWindow.tsx
│           ├── game-core/       # parser, drone state, execution (no React/Babylon)
│           ├── hooks/
│           └── styles/
├── docs/
├── packages/
├── pnpm-workspace.yaml
├── package.json
└── main.py
```

## Development workflow

`Research → Analysis → Proposal → Approval → Implementation → Testing`

Before adopting a dependency, repository, architecture, or external asset, record why it fits the MVP and verify its license and reuse conditions.

## Run from the repository root

Requirements: Python 3, Node.js 22+, and pnpm.

```bash
# Install dependencies (first run)
python main.py install

# Start the Vite development server
python main.py

# Typecheck, lint and production build
python main.py typecheck
python main.py lint
python main.py build

# Preview production output
python main.py start
```

The root launcher delegates to pnpm workspace scripts. It does not compile the project during `git pull`; Vite serves modules during development and produces optimized output only during a production build.

## Status

*Early implementation: Layer 0 visual farm scene and first Layer 1 editor-window slice. Runtime and gameplay systems remain planned.*

## License

No project license has been selected yet. Do not assume this repository or its contents are open source until a license is added.

## Sandbox mode

The initial editor script demonstrates the supported farming entities and basic Python operations. It runs in a temporary sandbox configuration with all research nodes unlocked and a large test inventory. This is for feature exploration only; it is not TFWR economy balance.
