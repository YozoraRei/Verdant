# Verdant — Roadmap & Milestone Plan

> Updated: 2026-12-01. This roadmap distinguishes implementation present on `main` from product requirements that remain incomplete. A merged prototype is not automatically production-ready.

## Delivery approach

Work in small, reviewable commits. Keep Game Core independent from React/Babylon, preserve the Python Worker boundary, and update documentation when behavior or decisions change. Run quality gates before merging and record checks that could not be run. See [Technology Stack](TECH-STACK.md), [Layer Architecture](LAYER-ARCHITECTURE.md), and [Project Status & Gap Analysis](PROJECT-STATUS-AND-GAP-ANALYSIS.md).

## Current implementation baseline

The current baseline is `main` at merge commit `71e4e7a` (PR #5, 2026-12-01).

### M1 — Web foundation and farm workspace
**Status: implemented prototype.**
- Vite 7, React 19, TypeScript 5.9, pnpm 10.
- Babylon.js 8 farm scene, camera and drone rendering.
- DOM/React workspace and CodeMirror 6 multi-window editor.
- Inventory and research UI.

### M2 — Python runtime and Game API
**Status: implemented client-side prototype.**
- Pyodide 314.0.8 in a module Web Worker.
- Background preload, Run/Stop/Step, per-Run namespace and runtime lifecycle.
- Registry-backed Python Game API and editor completion.
- RPC to Game Core; sequential action/animation handling.
- Runtime limits and COOP/COEP diagnostics/configuration for development and preview.

### M3 — Farm simulation and entity visuals
**Status: implemented sandbox foundation; fidelity/QA incomplete.**
- FarmState with ground, water, inventory, crop growth and harvesting.
- Simulated plantable entity behaviors: Grass, Bush, Tree, Carrot, Pumpkin, Sunflower and Cactus.
- Babylon FarmScene reflects farm snapshots with primitive placeholder meshes.
- TFWR verification notes identify confirmed, inferred/unverified and unimplemented mechanics.

### M4 — Player progression and learning content
**Status: not implemented as a complete player experience.**
- Research tree UI and ProgressionState exist, but current startup unlocks every node.
- Unlock calls bypass parent prerequisites; research costs are not charged.
- No authored lessons, missions, objectives, hints, completion criteria or mission evaluator.
- No persistence of player progress.

### M5 — Fairy AI tutor
**Status: not implemented.**
- Product requirement: contextual, hint-first programming tutor.
- Still needs learning-context model, safe tool boundary, prompt policy, evaluation and UX.

### M6 — Accounts, backend and verified competition
**Status: not implemented.**
- Registration/login, profile and durable saves.
- Server-authoritative mission evaluation and score validation.
- Achievements and leaderboard.
- Backend framework, database, hosting and migration strategy remain decisions to make.

## Next milestones (recommended order)

### P0 — Restore a trustworthy engineering feedback loop
1. Restore automated tests for Game Core, FarmState, ProgressionState, API registry, Worker lifecycle, editor completion and COOP/COEP configuration.
2. Add browser E2E smoke coverage for Pyodide preload, a short Python loop, API action sequencing, Stop/recovery and farm visual updates.
3. Run and record typecheck, lint and production build on the exact commit under review.
4. Fix known visual mismatch: use the dead material for dead pumpkins; inspect all placeholder entity models in browser.
5. Make the default crop-tour report failures clearly and handle probabilistic pumpkin death, or keep the demo deterministic for smoke use.

### P1 — Define a player-ready gameplay loop
1. Decide whether the initial release keeps TFWR-style research, uses lesson-gated unlocks, or combines them; do not ship unlock-all sandbox behavior as player progression.
2. Verify all planting costs, yields, timing and edge cases against primary TFWR sources; keep disputed values explicitly flagged.
3. Separate sandbox/test configuration from player starting inventory and progression.
4. Correct research nodes whose labels/descriptions imply APIs or mechanics that do not exist yet (for example `set_speed()`, `water()`, `fertilize()`, `simulate()`, `rank()`).
5. Implement one end-to-end lesson/mission: learning objective → starter code → execution → state-based validation → feedback → next unlock.
6. Expand to the MVP target of approximately 10–15 progressive missions only after the first mission loop is validated.

### P2 — Learning companion and platform
1. Implement Fairy as a contextual hint-first tutor tied to lesson and runtime diagnostics.
2. Design account/authentication and durable progress storage.
3. Add server-side mission replay/validation and score integrity before achievements or leaderboard.
4. Add deployment, monitoring, accessibility, performance and security review.

## Quality and release gates

A milestone is not complete merely because source files exist. Require:
- Automated unit/integration tests for domain logic and runtime contracts.
- Browser E2E for the actual Pyodide Worker and user-visible farm/editor flow.
- Typecheck, lint and production build on the candidate commit.
- Explicit manual QA for visual quality and accessibility.
- A known-limitations section and an updated documentation record.

The current repository has no automated test files, no E2E script, no test package script and no CI workflow for this project. The tests/workflow were removed in the sandbox changes merged by PR #5. Do not mark any quality gate as passed without fresh evidence.

## Scope guardrails

- Do not trust client-submitted score, inventory, unlocks or mission-completion claims.
- Do not call a restricted Pyodide Worker a security sandbox.
- Keep game-domain logic independent from React and Babylon.js.
- Keep TFWR-confirmed facts distinct from inferred, approximated and Verdant-designed behavior.
- Do not treat placeholder research nodes or registered entity names as implemented gameplay.
- Do not add Fairy/backend scope before the core lesson loop is testable.

## Commit conventions

Use Conventional Commits:
- `feat:` user-facing capability
- `fix:` bug fix
- `docs:` documentation only
- `test:` tests only
- `refactor:` behavior-preserving restructuring
- `chore:` tooling or maintenance
