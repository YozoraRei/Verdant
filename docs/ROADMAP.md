# Verdant — Roadmap & Milestone Plan

> Status: proposed plan. Milestones are delivery slices; their commit lists are intended commit-sized changes, not completed work.

## Delivery approach

Work in small, reviewable commits. Prefer feature branches and pull requests for implementation milestones. Keep commits focused, use the Conventional Commits style, and run the relevant checks before committing. The exact stack and architecture remain open until the research and design milestones are approved.

## Milestone overview

| ID | Milestone | Outcome |
|---|---|---|
| M0 | Repository foundation & product definition | Clear scope, documentation structure, contribution and quality conventions |
| M1 | Research & architecture decisions | Evidence-backed technology choices, system boundaries, data and security design |
| M2 | Farm simulation & command runtime | Playable deterministic farm core driven by the project's safe command set |
| M3 | Learning missions & progression | 10–15 coherent missions teaching programming concepts progressively |
| M4 | Web platform, identity & persistence | Usable web application with accounts and persisted player progress |
| M5 | Fairy learning companion | Context-aware AI tutoring with explanations, error help, and graduated hints |
| M6 | Results, achievements & leaderboard | Server-verified results, achievements, and basic rankings |
| M7 | MVP integration, QA & release | End-to-end MVP, deployment/runbook, security and acceptance checks |

---

## M0 — Repository foundation & product definition

**Goal:** Establish the project source of truth without prematurely choosing a technology stack or importing legacy code.

**Deliverables**
- Project README and scope.
- Reference-library structure with contribution/assessment rules; initially empty.
- Roadmap and commit plan.
- Lightweight conventions for branches, commits, pull requests, and decisions.

**Planned commits**
1. `docs: add Verdant project README`
2. `docs: scaffold external reference library`
3. `docs: add MVP roadmap and milestone plan`
4. `docs: define contribution and decision-record conventions` (only if needed after team workflow is agreed)

**Acceptance criteria**
- A new contributor can understand the product, MVP boundary, and workflow.
- No unreviewed external material or legacy implementation is copied into the repository.
- Proposed work is clearly distinguished from completed work.

## M1 — Research & architecture decisions

**Goal:** Compare viable approaches before implementation and record decisions with evidence.

**Research tracks**
- Public repositories and examples for browser-based simulation, grid/tile interaction, educational code editors, and safe interpreters.
- Frontend, backend, database, authentication, deployment, and observability options.
- AI provider/API options, structured context, cost controls, privacy, and safety.
- License compatibility and maintenance health for every candidate dependency/repository.

**Deliverables**
- Shortlist and comparison matrix with links, date checked, license, maintenance signals, fit, and trade-offs.
- System context/container diagrams and key request/data flows.
- Architecture Decision Records (ADRs) for stack, deployment, game runtime, persistence, and AI integration.
- Initial domain model, API boundaries, threat model, and testing strategy.

**Planned commits**
1. `docs(research): add repository and technology evaluation criteria`
2. `docs(research): record candidate repositories and dependency comparison`
3. `docs(architecture): add system context and component design`
4. `docs(architecture): record approved technology decisions`
5. `docs(security): document MVP threat model and trust boundaries`

**Acceptance criteria**
- Each selected technology has a documented reason and alternatives considered.
- Licenses and reuse constraints are checked before code/assets are adopted.
- Architecture decisions are reviewed before feature implementation begins.

## M2 — Farm simulation & command runtime

**Goal:** Build a deterministic, testable game core independent of the web UI.

**Deliverables**
- Farm world model: grid/terrain, player, crops, resources, and world state.
- A small, explicit command grammar and parser/validator.
- Deterministic interpreter with bounded execution (step/time/resource limits).
- Actions for movement and farm interactions such as planting, watering, and harvesting.
- Mission evaluation hooks and reproducible execution results.
- Unit tests for valid commands, invalid syntax, edge cases, and limits.

**Planned commits**
1. `feat(game): define farm world and state model`
2. `feat(runtime): define command grammar and parser`
3. `feat(runtime): implement bounded deterministic command execution`
4. `feat(game): add movement and farm interaction actions`
5. `feat(game): add state snapshots and mission evaluation interface`
6. `test(game): cover runtime rules and execution limits`

**Acceptance criteria**
- The same initial state and program produce the same result.
- Arbitrary host-language code is never evaluated.
- Invalid commands and excessive execution fail safely with useful diagnostics.

## M3 — Learning missions & progression

**Goal:** Turn the game core into a guided learning journey.

**Deliverables**
- Mission format for objectives, starting state, allowed commands, hints, and success conditions.
- Approximately 10–15 missions with increasing difficulty.
- Progression through sequence, variables/data, loops, conditionals, functions/parameters, and algorithms/optimization.
- Clear feedback for success, failure, and relevant programming concepts.

**Planned commits**
1. `feat(missions): define mission schema and validation`
2. `feat(missions): add introductory sequence missions`
3. `feat(missions): add variables and loop missions`
4. `feat(missions): add conditional and function missions`
5. `feat(missions): add algorithm and optimization challenges`
6. `test(missions): verify mission progression and completion rules`

**Acceptance criteria**
- Mission objectives and completion are validated by the game domain, not trusted from client claims.
- Each mission teaches a defined concept and has testable success conditions.
- The full MVP mission path is completable from a fresh player state.

## M4 — Web platform, identity & persistence

**Goal:** Deliver the application shell and durable player accounts/progress.

**Deliverables**
- Responsive application shell and navigation.
- Registration, login, logout, and profile.
- Game screen with farm view, command editor, run controls, and execution feedback.
- Backend API and database migrations/schema.
- Persistence for progress, mission results, and program run history.
- Authorization and input validation at API boundaries.

**Planned commits**
1. `feat(web): scaffold application shell and navigation`
2. `feat(auth): implement account registration and sessions`
3. `feat(profile): add player profile basics`
4. `feat(api): expose game session and execution endpoints`
5. `feat(data): persist player progress and mission results`
6. `feat(game-ui): connect editor and farm view to game runtime`
7. `test(platform): cover authentication and progress persistence`

**Acceptance criteria**
- A player can register, sign in, play, leave, and resume saved progress.
- Server-side authorization protects private player data.
- Run history is associated with the correct authenticated player.

## M5 — Fairy learning companion

**Goal:** Add an AI tutor that uses learning context without taking over the challenge.

**Deliverables**
- Chat UI and conversation lifecycle.
- AI service abstraction and provider configuration kept server-side.
- Context builder for current mission, supported commands, runtime diagnostics, and relevant player state.
- Tutoring policy: explain, ask guiding questions, and reveal hints progressively.
- Error explanation grounded in actual interpreter diagnostics.
- Rate limits, token/cost controls, privacy boundaries, and graceful fallback behavior.

**Planned commits**
1. `feat(fairy): add chatbot interface and conversation model`
2. `feat(ai): add server-side model provider adapter`
3. `feat(fairy): build mission and runtime context`
4. `feat(fairy): implement hint-first tutoring behavior`
5. `feat(fairy): explain interpreter diagnostics`
6. `test(fairy): test context boundaries and fallback behavior`

**Acceptance criteria**
- Secrets and provider credentials never reach the browser.
- Fairy receives only the context required for the current interaction.
- Fairy prefers hints and explanations over unsolicited full solutions.
- AI failure does not prevent the core game from being playable.

## M6 — Results, achievements & leaderboard

**Goal:** Make player outcomes persistent, trustworthy, and comparable.

**Deliverables**
- Server-side scoring rules and result verification.
- Achievement definitions and award logic.
- Leaderboard query/API and basic ranking UI.
- Protection against client-side score tampering and duplicate result submissions.

**Planned commits**
1. `feat(scoring): define server-authoritative scoring rules`
2. `feat(results): persist verified mission outcomes`
3. `feat(achievements): award and display player achievements`
4. `feat(leaderboard): add ranking API and query model`
5. `feat(leaderboard-ui): display basic player rankings`
6. `test(scoring): cover tampering and duplicate submission cases`

**Acceptance criteria**
- Scores are derived or verified on the server from trusted game execution.
- Client-supplied score values are never accepted as authoritative.
- Ranking order is deterministic and based on documented rules.

## M7 — MVP integration, QA & release

**Goal:** Validate the complete learning loop and prepare a small, maintainable release.

**Deliverables**
- End-to-end tests for registration → mission → run → result → resume → Fairy help.
- Accessibility, responsive layout, performance, and security checks appropriate to MVP.
- Error handling, structured logs, and basic operational visibility.
- Environment/configuration documentation, deployment workflow, and backup/recovery notes.
- Known limitations and next-step backlog.

**Planned commits**
1. `test(e2e): cover core player learning journey`
2. `fix: address MVP integration and usability issues`
3. `chore(security): harden configuration and production defaults`
4. `docs(ops): add setup deployment and recovery guide`
5. `docs(release): document MVP acceptance and known limitations`
6. `chore(release): prepare Verdant MVP release`

**Acceptance criteria**
- A new player can complete the MVP journey without developer intervention.
- Core gameplay works even if the AI service is unavailable.
- Security-sensitive checks run on the server.
- Setup, deployment, and known limitations are documented.

---

## Commit conventions

Use Conventional Commits:

- `feat:` user-facing capability
- `fix:` bug fix
- `docs:` documentation only
- `test:` tests only
- `refactor:` behavior-preserving restructuring
- `chore:` tooling, maintenance, or release tasks
- Optional scopes: `game`, `runtime`, `missions`, `auth`, `api`, `fairy`, `ai`, `data`, `leaderboard`.

Examples:
- `feat(runtime): enforce instruction budget`
- `docs(architecture): record database decision`
- `test(scoring): reject client-submitted score values`

Each commit should:
- represent one coherent change;
- pass relevant formatting, lint, type, and test checks;
- avoid mixing unrelated refactors and features;
- update documentation when behavior or decisions change.

## Scope guardrails

- No multi-game portal in the MVP.
- No arbitrary code execution or general-purpose language runtime.
- No client-authoritative score or mission completion.
- No AI dependency in the critical game execution path.
- No adoption of legacy architecture or external code before inspection and approval.
- No technology selection in advance of M1 research and ADR review.

## Planning notes

- Milestones are ordered by dependency, but some documentation and design tasks can overlap.
- Dates and estimates are intentionally omitted until team capacity and stack are known.
- GitHub Milestone objects/issues can be created when the project owner confirms the desired issue-tracking workflow; this document is the initial source of truth for the plan.
