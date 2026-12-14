# Verdant — Roadmap & Milestone Plan

> Updated: 2026-12-05. This roadmap distinguishes the implementation currently present on `main` from the product work still to be completed. A merged prototype is not automatically production-ready.

## Product direction and sequencing

Build Verdant in this order:

1. Complete the core gameplay experience.
2. Complete player progression and upgrade systems.
3. Build the AI Tutor as the learning experience.
4. Build the backend and database.
5. Complete visual production and polish.
6. Finish the P0 engineering stabilization and release pass.

**No standalone Lesson/Mission System is planned.** The AI Tutor is responsible for guiding players, explaining programming concepts and errors, providing contextual hints, and shaping learning challenges. Progression and upgrades remain explicit game systems, but they should not depend on a separate authored lesson pipeline.

Visual/art production is intentionally deferred until the gameplay and major systems are stable. During development, continue doing the minimum checks needed to avoid breaking existing functionality; the final P0 phase is the comprehensive stabilization and release gate, not a reason to work without basic verification.

## Current implementation baseline

The baseline documented in the previous roadmap was `main` at merge commit `71e4e7a` (PR #5, 2026-12-01). Re-check the branch before using this as a statement of the latest commit.

### Existing foundation — web workspace and runtime
**Status: implemented prototype.**
- Vite 7, React 19, TypeScript 5.9 and pnpm 10.
- Babylon.js 8 farm scene, camera and drone rendering.
- DOM/React workspace and CodeMirror 6 multi-window editor.
- Pyodide in a module Web Worker, including preload and Run/Stop/Step lifecycle.
- Registry-backed Python Game API, editor completion and RPC to Game Core.
- Runtime limits and COOP/COEP diagnostics/configuration for development and preview.

### Existing foundation — farm simulation
**Status: implemented sandbox foundation; gameplay fidelity and QA incomplete.**
- FarmState with ground, water, inventory, crop growth and harvesting.
- Simulated plantable entity behaviors: Grass, Bush, Tree, Carrot, Pumpkin, Sunflower and Cactus.
- Babylon FarmScene reflects farm snapshots with primitive placeholder meshes.
- TFWR verification notes distinguish confirmed, inferred/unverified and unimplemented mechanics.

### Existing foundation — progression
**Status: partial prototype; not yet player-ready.**
- Research tree UI and ProgressionState exist.
- Current startup behavior unlocks every research node.
- Unlock calls bypass parent prerequisites and research costs are not charged.
- No durable player progression persistence.
- Research and upgrade behavior needs to be completed and balanced as part of the progression milestone.

### Not yet implemented
- Contextual AI Tutor.
- Backend, database, accounts/authentication and durable cloud saves.
- Production-ready visual assets and final art polish.
- Comprehensive automated tests, browser E2E coverage and CI/release gates (verify current repository state before treating this as current).

## Roadmap and milestones — recommended order

### P1 — Complete core gameplay

**Goal:** Make the central farm-automation loop coherent, complete and enjoyable before expanding learning or platform scope.

1. Complete and verify the Drone Controller, movement, world bounds and action sequencing.
2. Complete the Farm Simulation: planting, tilling, growth, harvesting, water, fertilizer and crop-specific mechanics.
3. Audit the Game API so every exposed/advertised function has real, tested gameplay behavior; remove, hide or clearly mark placeholders.
4. Complete entity behavior and gameplay rules, including costs, yields, timing, edge cases and failure states.
5. Complete inventory and economy behavior: resource consumption, rewards, costs and meaningful resource constraints.
6. Tune game ticks, growth speed, drone behavior and simulation feedback.
7. Separate Sandbox Configuration from Player Configuration. Keep a developer sandbox with abundant resources and broad unlocks for testing; define a balanced player starting state for the eventual player experience. Do not ship the unlock-all sandbox setup as normal player progression.
8. Verify gameplay rules against primary references where Verdant aims to reproduce TFWR; label inferred, approximated and Verdant-designed mechanics explicitly.
9. Establish a playable gameplay loop that can be exercised without relying on unfinished backend or AI features.

**Exit criteria:** The main farm automation loop works consistently; core APIs map to implemented mechanics; economy and simulation rules are coherent; sandbox and player starting configurations are separate.

### P2 — Progression and upgrade systems

**Goal:** Give players meaningful long-term development through research, unlocks and upgrades.

1. Define the progression model, research tree structure and prerequisite rules.
2. Implement real unlock validation, prerequisite checks and resource-cost deduction.
3. Implement upgrade systems for the drone, farm and other relevant gameplay capabilities.
4. Connect research unlocks to the actual Game API and gameplay capabilities.
5. Implement progression rewards and resource sinks that support the gameplay economy.
6. Balance progression pacing, upgrade value, costs and unlock order.
7. Define reset/new-run behavior and progression state transitions.
8. Keep progression state behind a clear domain interface so it can later be persisted by the backend.

**Scope decision:** Do not create a standalone Lesson System, Mission System, authored lesson catalog or mission evaluator. Progression should be driven by game-system rules and player actions; AI Tutor will provide the educational guidance.

**Exit criteria:** Unlocks and upgrades are functional, validated and balanced; no advertised research node points to a missing capability; progression can be initialized and exercised independently of persistence.

### P3 — AI Tutor

**Goal:** Make the AI Tutor the primary educational guide within the game.

1. Design a learning-context model using the player's code, runtime diagnostics, available APIs, farm state and progression state.
2. Implement contextual explanations of Python syntax, programming concepts and Verdant APIs.
3. Diagnose code errors and explain why they happen in language appropriate to the player's level.
4. Provide progressive, hint-first guidance rather than immediately giving away complete solutions.
5. Explain the consequences of code execution by referring to drone actions and farm state.
6. Suggest next steps, experiments and contextual challenges based on what the player is doing.
7. Track useful learning context and adapt explanations to the player's demonstrated understanding.
8. Define a safe, constrained tool boundary between the model and game runtime; the tutor must not gain unrestricted execution or authority over trusted game state.
9. Integrate the tutor UX into the editor and gameplay workspace.

**Scope decision:** AI Tutor replaces the need for a fixed, standalone lesson flow. It may guide players through structured learning goals, but those goals do not require a separate Lesson/Mission subsystem.

**Exit criteria:** The tutor can understand the current coding/game context, give useful and safe hints, explain errors, and guide learning without taking control away from the player.

### P4 — Backend and database

**Goal:** Add durable player identity, persistence and server-authoritative handling of important data.

1. Choose backend architecture, framework, hosting approach and database.
2. Design database schema and migration strategy for accounts, profiles, progression, upgrades, inventory and saves.
3. Implement registration, login, authentication and player profiles.
4. Implement durable save/load and synchronization between client and server.
5. Persist relevant AI Tutor learning context and interaction history with appropriate data minimization and privacy controls.
6. Validate important state transitions on the server; do not trust client-submitted inventory, unlocks, progression or scores.
7. Add server-side validation/replay for any future competitive scoring, achievements or leaderboard.
8. Define backup, migration, observability and operational recovery procedures.

**Exit criteria:** Player data survives sessions and devices; server-side validation protects important state; the client/server contract is documented.

### P5 — Visual production, assets and UI polish

**Goal:** Invest in final art direction and visual quality after gameplay, progression, AI Tutor and platform foundations are stable.

1. Establish a consistent low-poly art direction, palette, scale and asset guidelines.
2. Create or refine environment, terrain, crops, props, buildings, drone and character assets.
3. Create textures using AI image-generation tools, then review and adapt them for consistent style, UV layout and in-game use.
4. Create low-poly 3D models through **GPT-generated Python scripts for Blender** (procedural geometry and scripted modeling).
5. **Do not use dedicated AI 3D-model generation services such as Meshy.** The intended workflow is to use GPT to write and iterate Blender modeling code, with Blender generating the actual meshes.
6. Build reusable Blender scripts and procedural asset-generation workflows where practical.
7. Optimize polygon counts, topology, UVs, materials, texture sizes and draw calls.
8. Replace primitive placeholder meshes and resolve visual mismatches.
9. Polish animations, particles, transitions, interaction feedback, UI layout and accessibility.
10. Perform visual and performance QA across supported screen sizes and devices.

**Asset-production decisions:**
- **Textures:** AI-assisted texture creation.
- **3D models:** GPT writes Python code/scripts that generate low-poly models in Blender.
- **Avoid:** AI services whose primary purpose is automatically generating 3D models (for example, Meshy).

**Exit criteria:** The game has a coherent visual identity, placeholder assets have been replaced where needed, and visual quality does not compromise runtime performance or usability.

### P0 — Final engineering stabilization and release preparation

**Goal:** Run a comprehensive quality, security and release pass after the product systems and visual direction are in place.

1. Restore or establish automated unit tests for Game Core, FarmState, progression/upgrades, API registry and runtime contracts.
2. Add integration tests for the Python Worker ↔ RPC ↔ Game Core boundary and state synchronization.
3. Add browser E2E coverage for startup, Pyodide preload, Python execution, API action sequencing, farm updates, progression/upgrades, AI Tutor flows, save/load and recovery.
4. Verify Stop behavior, worker lifecycle, timeout handling, error reporting and reinitialization.
5. Verify Sandbox and Player configurations independently; ensure developer-only settings cannot leak into normal player sessions.
6. Run typecheck, lint and production build on the exact release candidate; record results and unresolved failures.
7. Review security boundaries, server-authoritative validation, AI tool permissions, data privacy and abuse cases.
8. Review performance, memory use, accessibility, browser compatibility and responsive behavior.
9. Establish and verify CI/CD, deployment, monitoring, backup and rollback procedures.
10. Run full regression and release acceptance testing; document known limitations.

**Important:** Basic local checks and targeted tests should still be run during every milestone when practical. P0 is the final comprehensive stabilization/release phase, not a direction to postpone all testing until the end.

**Exit criteria:** The release candidate passes documented quality gates, critical user flows are covered, deployment and rollback are understood, and known limitations are explicit.

## Quality principles throughout development

- Keep Game Core independent from React and Babylon.js.
- Preserve the Python Worker boundary and do not describe a restricted Pyodide Worker as a security sandbox.
- Keep TFWR-confirmed facts distinct from inferred, approximated and Verdant-designed behavior.
- Do not treat placeholder research nodes, registered entity names or UI labels as implemented gameplay.
- Keep developer Sandbox Configuration separate from Player Configuration.
- Do not trust client-submitted inventory, unlocks, progression or scores.
- Do not introduce a standalone Lesson/Mission system; AI Tutor is the learning guide.
- Defer final visual production and polish until P5, while allowing functional placeholder visuals during earlier milestones.
- Update this roadmap and relevant technical documentation when scope, behavior or architecture decisions change.

## Commit conventions

Use Conventional Commits:
- `feat:` user-facing capability
- `fix:` bug fix
- `docs:` documentation only
- `test:` tests only
- `refactor:` behavior-preserving restructuring
- `chore:` tooling or maintenance


## Rework branch status — 2026-12-14

Active implementation branch: `feature/gameplay-engine-rework`, based on `feature/multiple-drones`. This section supersedes older baseline notes when describing this branch; it does not claim that the branch has been merged or released.

### Implemented in the rework branch
- Cooperative scheduler processes bounded batches (32 continuation steps per Worker turn).
- A failed Drone task no longer automatically cancels child tasks; explicit Run cancellation remains fleet-wide.
- World tick backlog is retained across slow render frames, with bounded catch-up per frame.
- Player Configuration is the default: root-only research and 200 starting Hay.
- Developer Sandbox is opt-in through `?sandbox=1` and visibly labeled.
- Research purchases enforce parent prerequisites and atomically debit inventory.
- Research purchase and Game Core unlock contract tests are included in the test command.
- get_cost() reports entity and research costs; unlock() purchases research after Auto_Unlock.
- Livestock APIs and livestock products are removed from the active player-facing registry/HUD. Bees, flowers, pollination and honey remain in scope.
- The initial workspace is a player-first starter script rather than an all-systems demo.

### Still open
- Full crop/entity edge-case audit and TFWR fidelity pass; deterministic contract tests now cover water acceleration/cap, fertilizer growth reduction and destructive harvest of immature crops, while pumpkin grouping, cactus chains, sunflower bonuses and tree adjacency remain open.
- Verify crop yields/costs that are marked unverified.
- Extend upgrade effects beyond the implemented Speed movement multiplier and Grass yield multiplier; remove or revise any research description that still implies an unimplemented upgrade.
- Finish active farm management/economy UX and durable save boundaries.
- Complete remaining research automation and Game API contract tests (get_cost supports unlocks; unlock is gated by Auto_Unlock).
- Implement Fairy AI Tutor.
- Select and implement backend/database/authentication and server-authoritative save/score validation.
- Complete browser E2E, cross-origin isolation checks, performance profiling and release QA.
- Final art production and visual polish remain deferred to P5.

### Scope clarifications
- Do not create a separate Lesson/Mission subsystem; contextual learning belongs to Fairy.
- Bees are an active ecosystem pillar; livestock is future scope.
- Do not add Scarecrow/N-Queens or other mechanics unless they are explicitly adopted in the GDD.
