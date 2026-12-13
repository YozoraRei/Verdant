# Verdant — Project Status & Gap Analysis

> **Review date:** 2026-12-01  
> **Branch:** `main`  
> **Implementation baseline:** merge commit [`71e4e7a`](https://github.com/YozoraRei/Verdant/commit/71e4e7a70bb6ba8cc2eb90e9cb8a98d299311231), which merged PR #5.  
> **Method:** repository source and documentation review. This is a code/documentation assessment, not a successful build or browser QA report.

## 1. Executive assessment

Verdant has progressed beyond a static farm/editor mock-up. The current `main` contains a client-side programming-game prototype with:

- A Babylon.js farm scene and a DOM-based multi-window code workspace.
- CodeMirror 6 with Python editing and registry-backed completion.
- Real Python execution through Pyodide in a module Web Worker.
- A typed Game API registry and a TypeScript Game Core that owns drone, farm, inventory and progression state.
- A farm simulation for a subset of plantable entities and corresponding placeholder 3D models.

However, the current build is **a technical sandbox, not yet the MVP learning product**. It has no authored lesson/mission loop, no Fairy tutor, no accounts or durable saves, no backend-authoritative validation, and no verified leaderboard. The default session unlocks every research node and supplies a large test inventory, so the current build does not demonstrate player progression or a balanced economy.

**Overall assessment:** core technical prototype exists; product learning loop and platform layer remain largely unimplemented. The next milestone should be to restore reliable quality gates and deliver one complete, verifiable learning mission—not to add more crop mechanics or AI/backend scope immediately.

## 2. Product target versus current implementation

The target recorded in the project README is one cohesive programming farm with approximately 10–15 progressive missions, a player-facing editor, a documented bounded Game API/runtime, Fairy hint-first tutoring, accounts/profiles/saved progress, and server-verified results/leaderboard.

| Product capability | Current evidence on `main` | Assessment |
|---|---|---|
| 3D farm world | Babylon.js FarmScene, configured 4×4 bounds, camera, drone renderer, ground and entity placeholder meshes | **Implemented prototype** |
| Programming workspace | React/DOM workspace, multiple CodeMirror 6 editor windows, file controls and completion | **Implemented prototype** |
| Real Python execution | Pyodide 314.0.8 in module Worker, preload, Run/Stop/Step, RPC bridge and budgets | **Implemented client-side**; requires browser verification and COOP/COEP |
| Game API | Central registry, API metadata, validation, autocomplete and worker manifest | **Implemented subset**; not full TFWR API |
| Farm simulation | FarmState, inventory, growth, ground, water, fertilizer and selected entity-specific rules | **Partial**; some values/edge cases unverified |
| Farm visual models | Placeholder meshes for current plantable entities | **Partial**; no finished assets or full growth animations |
| Learning progression | Research tree UI and ProgressionState | **Sandbox only**; all nodes start unlocked and unlock bypasses parent prerequisites |
| 10–15 lessons/missions | No lesson authoring, objective definitions or mission evaluator found | **Not implemented** |
| Fairy AI tutor | No tutor feature/integration found | **Not implemented** |
| Accounts and profiles | No backend/auth implementation found | **Not implemented** |
| Durable progress and run history | No persistence implementation found | **Not implemented** |
| Server-authoritative completion and scoring | Game state currently lives in browser/Game Core | **Not implemented** |
| Leaderboard and achievements | Research labels/placeholders exist, but no server-backed system | **Not implemented** |
| Automated quality gates | No test files, test script, E2E script or CI workflow on current tree | **Missing / regression risk** |

## 3. What is actually implemented

### 3.1. UI and rendering

- React 19 + Vite 7 + TypeScript 5.9.
- Babylon.js 8 scene and camera.
- Current farm bounds are shared between Game Core and FarmScene.
- FarmScene receives a FarmSnapshot and updates ground caps and entity meshes from tile state.
- Entity geometry is primitive placeholder art. The carrot has a simple root; several other models are simplified shapes.
- The dead-pumpkin branch still calls the normal pumpkin material even though a dead material is declared. This is a confirmed source-level visual defect.

### 3.2. Python and Game Core

- Pyodide 314.0.8 is loaded in a module Web Worker.
- Runtime preload and lifecycle are managed by PythonRuntimeController/runtime lifecycle.
- Each Run uses a fresh Python namespace while Game Core state persists.
- Python API calls are bridged to Game Core; the Worker is not the owner of farm state.
- Game Core validates API existence, unlock state, arguments, entity/target constraints and Run budget before state mutation.
- Stop, timeout and action sequencing are implemented in the client architecture.
- SharedArrayBuffer-based synchronous-looking API calls require a secure, cross-origin-isolated page and Worker.

The Worker improves UI responsiveness but is **not a security sandbox**. Import restrictions and removed builtins are policy guardrails, not a defense against a determined client. Never use client-side state as authoritative competition evidence.

### 3.3. Farm and sandbox configuration

The current runtime starts with:
- Every research node in `RESEARCH_NODES` already unlocked.
- Parent prerequisite checks bypassed by `ProgressionState.unlock()`.
- A deliberately large inventory: 20,000 Hay/Wood/Carrot, 5,000 Pumpkin, and 1,000 each of Cactus, Gold, Bone, Power, Water, Fertilizer and Weird Substance.
- A default Python script that attempts to visit Grass, Bush, Tree, Carrot, Pumpkin, Sunflower and Cactus, then prints basic Python calculations.

This is useful for feature exploration, but it hides the intended unlock/economy loop. The crop-tour script is not a substitute for automated tests and has not been confirmed by a browser smoke run in the evidence reviewed here.

## 4. TFWR fidelity and design mismatches

The Game Core implements several TFWR-inspired rules, including crop growth, watering/fertilizer effects, tree-neighbor slowdown, pumpkin death/giant pumpkins, sunflower bonuses and cactus chain harvesting. The repository's verification matrix also identifies uncertain base yields, planting costs, unlock semantics and edge cases.

Important gaps and mismatches:

1. **Research/progression is not player-ready.** All nodes are initially unlocked; costs are display-only; parent prerequisites are bypassed.
2. **Some research node labels/descriptions advertise APIs that are not implemented**, such as `set_speed()`, `water()`, `fertilize()`, `simulate()` and `rank()`. The implemented water/fertilizer interaction is through `use_item()`.
3. **The Grass research node gates `harvest()` in the registry**, while the TFWR reference notes treat harvesting as an initial command and Grass as a yield upgrade. This should be reconciled before claiming faithful progression.
4. **Several entity identifiers are only namespace/type entries.** Hedge, Treasure, Apple and Dinosaur gameplay systems are not simulated; polyculture, mazes, infection, hats, multi-drone and upgrade levels are absent.
5. **Some planting costs/base yields remain explicitly flagged as unverified** in `farm-entities.ts`. Do not silently promote these values to confirmed TFWR facts.

See [TFWR fidelity verification](references/tfwr-verification.md) for confidence categories and known gaps.

## 5. Engineering and verification risks

### P0 — Restore feedback and regression protection

The merge of PR #5 removed automated test files, the E2E script and the GitHub Actions quality workflow. The recursive `main` tree currently contains no test/spec/E2E files, and root/web package scripts expose no test command.

This is a significant regression risk because the same merge changed Game Core, FarmState, Game API, Python bootstrap, progression, FarmScene and default gameplay code. Restore tests before substantial further changes.

The current review did not run typecheck, lint, production build or a browser session. The presence of scripts is not proof that they pass. Record results only after running them on the exact commit.

### P1 — Verify the actual player-facing loop

- Run the default Python crop tour in a supported browser with COOP/COEP enabled.
- Confirm Pyodide preload, Run, Step, Stop and recovery.
- Confirm that farm state and rendered entity models stay synchronized after each action.
- Fix the dead-pumpkin material and visually inspect all placeholder models.
- Make the sample report individual failures and handle the probabilistic pumpkin-death case.

### P1 — Separate sandbox and player configuration

Move test inventory and unlock-all behavior behind an explicit development/sandbox configuration. Define a player-start profile separately. Restore prerequisite checks only after research nodes, API unlocks, planting costs and lesson completion are designed together.

### P1 — Deliver one vertical-slice mission

Before creating 10–15 missions, implement one complete lesson:
1. A clear learning objective.
2. A short explanation and starter program.
3. A farm state/task setup.
4. Player code execution.
5. Deterministic, state-based completion validation.
6. Graduated hints and feedback.
7. A persisted completion record and next unlock.

This validates the core educational product rather than merely adding more simulation features.

### P2 — Add platform capabilities

After the lesson loop is proven:
- Design authentication and player profiles.
- Add durable progress, mission attempts and run history.
- Move mission completion/score verification to a trusted server.
- Implement Fairy as a contextual, hint-first tutor.
- Add achievements and leaderboard only after server-side integrity exists.
- Select production hosting and configure COOP/COEP.

## 6. Recommended milestone order

| Priority | Milestone | Exit criteria |
|---|---|---|
| P0 | Restore automated quality gates | Unit/integration tests, browser E2E smoke test, CI, typecheck/lint/build results |
| P1 | Stabilize sandbox | Default crop tour browser-verified; renderer defects fixed; test config isolated |
| P1 | Player progression design | Verified research graph, economy, costs and lesson/unlock contract |
| P1 | First complete mission | End-to-end learning objective and trusted completion evaluation |
| P2 | Expand curriculum | 10–15 missions with increasing programming concepts |
| P2 | Fairy tutor | Context-aware explanations and graduated hints tied to lessons/runtime |
| P2 | Backend and persistence | Auth, profiles, durable progress and server-side validation |
| P3 | Competitive/social layer | Verified achievements and leaderboard |

## 7. Current release judgment

The current `main` is suitable as a **development sandbox for continuing technical prototyping**. It should not yet be described as a playable educational MVP or a TFWR-faithful progression game.

Do not treat the following as release-ready:
- Unlock-all research and test inventory.
- Placeholder entity models.
- Unverified economy/TFWR values.
- A demo script without browser verification.
- Client-only mission/score state.
- A repository with no automated regression suite.

## 8. Evidence and source files reviewed

Primary implementation files:
- `apps/web/src/App.tsx`
- `apps/web/src/components/FarmScene.tsx`
- `apps/web/src/hooks/useDroneRuntime.ts`
- `apps/web/src/game-core/api/definitions.ts`
- `apps/web/src/game-core/api/game-core.ts`
- `apps/web/src/game-core/farm/farm-entities.ts`
- `apps/web/src/game-core/farm/farm-state.ts`
- `apps/web/src/game-core/progression/progression-state.ts`
- `apps/web/src/game-core/progression/research-tree.ts`
- `apps/web/package.json`, root `package.json`, `main.py`

Project documents:
- [README](../README.md)
- [Layer Architecture](LAYER-ARCHITECTURE.md)
- [Technology Stack](TECH-STACK.md)
- [Roadmap](ROADMAP.md)
- [Game API](GAME_API.md)
- [Python Runtime](PYTHON_RUNTIME.md)
- [TFWR fidelity verification](references/tfwr-verification.md)

Historical reports are snapshots of their respective dates; they are not the current source of truth.


---

## 9. Reassessment — rework branch (2026-12-14)

The analysis above is a historical snapshot of `main` at the 2026-12-01 baseline. The active branch `feature/gameplay-engine-rework` now contains additional work and should be assessed separately.

### Source-level changes present
- Cooperative scheduler batches up to 32 continuation steps per Worker turn.
- Failed parent tasks do not automatically cancel independently scheduled children.
- WorldTickController retains elapsed tick backlog across bounded catch-up batches.
- Default Player Configuration starts with only the free Loops root and 200 Hay.
- get_cost() now returns entity and research costs; unlock() purchases research after Auto_Unlock, using the same atomic transaction as the UI.
- Developer Sandbox is opt-in with `?sandbox=1`, all research unlocked and test inventory.
- Research purchases enforce parent prerequisites and charge inventory atomically through Game Core.\n- get_cost() reports entity and research costs; unlock() purchases research after Auto_Unlock.
- API and progression tests have been added to the package test command.
- Active Game API and HUD no longer expose livestock actions or livestock products.
- Bees, flowers, pollination and honey remain active product scope.
- Initial editor workspace is a simple onboarding script, not the previous multi-system demo.

### Not yet verified
No successful typecheck, test, lint, production build or browser smoke result is recorded yet for the current head. GitHub Actions status must be checked against the current branch head before any release claim.

### Remaining release gaps
- Verify and complete crop/entity mechanics, costs, yields and edge cases.
- Extend upgrade effects beyond the implemented Speed movement multiplier and Grass yield multiplier; remove or revise any remaining research description that implies an unimplemented upgrade.
- Finish management/economy flows and local/cloud persistence.
- Fairy AI Tutor is not implemented.
- Backend, database, authentication and server-authoritative save/score validation are not implemented.
- No browser E2E suite, production deployment, observability or rollback process has been verified.
- Placeholder 3D art remains; P5 visual production is deferred.

### Product-scope guardrails
- No standalone Lesson/Mission subsystem; Fairy is the contextual learning guide.
- Bees are part of the intended farm ecosystem; livestock remains future scope.
- Scarecrow and N-Queens are not in the current GDD scope and are not being introduced by this rework.
