# Verdant — Technology Stack & Frontend Architecture

> This document records technology present on `main` separately from future product/platform decisions. Source presence is not the same as production readiness.

## 1. Confirmed current stack

| Area | Current choice | Evidence / responsibility |
|---|---|---|
| Web tooling and dev server | Vite 7 | `apps/web/vite.config.ts`; development and production bundling |
| UI framework | React 19 | `apps/web`; UI composition |
| Language | TypeScript 5.9 | Frontend source and type checking |
| 3D engine | Babylon.js 8 | `@babylonjs/core`; farm scene, camera, meshes, materials and lighting |
| Editor | CodeMirror 6 | `@codemirror/*`; Python editing and completion |
| Python runtime | Pyodide 314.0.8 | CPython in WebAssembly, loaded in a module Web Worker |
| Package manager | pnpm 10 workspaces | Root `package.json` and `pnpm-workspace.yaml` |
| Runtime requirement | Node.js 22+ | Root `package.json` |
| Local launcher | Python 3 | Root `main.py` delegates to pnpm scripts |
| Domain state | TypeScript Game Core | API registry, drone, farm, inventory and progression state |

Next.js is not the current web framework. There is no backend framework, ORM, database or production hosting platform selected in the repository.

## 2. Current application layout

```text
apps/web/
  config/                     # COOP/COEP isolation middleware
  public/                     # static assets and _headers example
  src/
    App.tsx
    adapters/                 # Babylon drone renderer
    components/               # FarmScene, editor windows, research, inventory
    editor/                   # CodeMirror completion and Python vocabulary
    game-core/
      api/                    # GameApiRegistry and GameCore
      commands/               # legacy/simple command parser
      drone/
      farm/
      progression/
      runtime/                # Pyodide controller, RPC, lifecycle
    hooks/
    workers/                  # Python runtime worker
docs/
main.py
package.json
pnpm-workspace.yaml
```

## 3. Rendering and UI

- Babylon.js owns the 3D scene, camera, farm meshes and drone visual adapter.
- React composes the application and DOM overlays.
- CodeMirror 6 provides Python editing, line numbers, indentation and registry-backed completion.
- FarmScene consumes `FarmSnapshot` and renders placeholder entity meshes for the currently simulated crops/entities.
- The farm and editor workspace interaction are coordinated at the app layer; UI windows are DOM elements, not Babylon meshes.

The entity geometry is still primitive placeholder art. It does not provide final models, detailed crop silhouettes or complete growth-stage animation.

## 4. Python runtime and isolation

- Pyodide 314.0.8 runs in a module Web Worker.
- The runtime preloads in the background and is reused across Runs.
- Each Run receives a fresh Python namespace; Game Core state persists between Runs.
- Python-to-Game-Core calls use an RPC bridge. The main thread validates and commits state; the Worker does not own farm state.
- SharedArrayBuffer is used for synchronous-looking Game API calls, requiring a secure, cross-origin-isolated context with COOP/COEP headers.
- Import restrictions and removed builtins are policy guardrails, not a security sandbox. Browser code and client-side state are controlled by the player and cannot establish authoritative competition results.

See [Python Runtime](PYTHON_RUNTIME.md) for lifecycle, budgets, Stop behavior, headers and security notes.

## 5. Game Core

The current TypeScript domain includes:
- Drone position and farm bounds.
- Farm tiles, ground types, water, crop growth, harvesting and inventory.
- Entity-specific behavior for the currently simulated plantable entities.
- Research state and Game API unlock checks.
- API registry metadata used by runtime and editor completion.

The Game Core is a client-side simulation. It is not backed by an authoritative server or durable player database.

## 6. Development and quality commands

Run from the repository root:

```bash
python main.py install
python main.py
python main.py typecheck
pnpm test
python main.py lint
python main.py build
python main.py start
```

The historical main baseline did not expose a test script. The active rework branch adds `pnpm test` for Game Core API, farm, progression, runtime and session contract tests. Browser E2E remains absent and must be added before release.

## 7. Decisions still open

- Backend framework and API hosting.
- Database and migrations for accounts, profiles, lessons, progress and run history.
- Authentication/session strategy.
- Server-authoritative mission replay and score verification.
- Production hosting and COOP/COEP header configuration.
- AI provider/integration, context retrieval and safety/evaluation for Fairy.
- Final 3D asset pipeline and licensing/attribution.

Do not select infrastructure solely because it is common; tie each decision to MVP requirements, operating constraints and security needs.


## 8. Rework branch update — 2026-12-14

The active branch is feature/gameplay-engine-rework, based on feature/multiple-drones.

- The app now starts in Player Configuration (Loops unlocked, 200 Hay); Developer Sandbox is opt-in through ?sandbox=1.
- Research costs are charged atomically; get_cost() supports entities and research unlocks; unlock() is available after Auto_Unlock.
- Speed and Power affect action animation pacing; Grass research applies a provisional 2× Hay yield multiplier.
- The active Game API excludes livestock actions/products while retaining bees, beehives, pollination and honey.
- Automated tests cover API transactions, research graph/gates, crop/farm rules, bees, runtime scheduling, world ticks and session configuration.
- CI has passed typecheck, tests, lint and production build on a tested head. The exact branch head may advance after documentation-only commits; check the PR's latest workflow status before release.

## 9. Infrastructure decisions still open

No backend framework, database provider, production hosting, domain, authentication provider or Fairy LLM provider is configured. The current Game Core remains client-side and is not authoritative for competitive results. Do not store trusted progression or leaderboard scores from client-supplied snapshots. Implementing account saves, server-side action replay, Fairy API proxying and production deployment requires an explicit server environment and secrets; these are not present in the repository.
