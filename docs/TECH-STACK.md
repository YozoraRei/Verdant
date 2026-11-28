# Verdant — Technology Stack (M2)

> Status: core technology choices confirmed by the project owner. Supporting implementation choices and security/validation details remain open until their own decisions are reviewed.
>
> This document records the currently selected options. It does not claim that the stack has been implemented.

## 1. Confirmed technology decisions

| Area | Selected technology | Responsibility |
|---|---|---|
| Web framework | Next.js | Web application and routing |
| Frontend language | TypeScript | Frontend, client-side game engine, and shared game contracts |
| Player programming language | Python | Language written by players to control the farm |
| Python runtime | Pyodide in the browser | Execute player Python code client-side |
| Runtime isolation mechanism | Web Worker | Keep Python execution off the browser main thread and allow the UI to remain responsive |
| Game engine | TypeScript on the client | Farm world state, commands/actions, simulation, events, and mission logic |
| 3D engine | Babylon.js | Render the farm world, entities, camera, and animations |
| Code editor | CodeMirror 6 | Python source editing |
| Database | PostgreSQL | Persist users, tasks, progress, run history, achievements, and verified results |

The choices above are confirmed. The exact package versions, deployment topology, authentication implementation, ORM, and API organization are not selected by this document.

## 2. Client-side gameplay architecture

The MVP client is responsible for the interactive gameplay loop:

1. The player edits Python in CodeMirror 6.
2. The application sends the source to the Pyodide runtime running in a Web Worker.
3. A small, explicit Python game API exposes supported farm operations.
4. Python API calls are translated into structured messages/commands.
5. The TypeScript Game Engine validates and applies commands to the game state.
6. Game events/state updates are consumed by the Babylon.js renderer.
7. The UI displays execution output, diagnostics, and mission feedback.

### Responsibility boundaries

- **CodeMirror 6:** editing only; it does not execute code.
- **Pyodide Worker:** Python runtime and execution lifecycle; it does not manipulate Babylon.js objects.
- **Python game API / bridge:** maps supported Python calls to structured game commands.
- **TypeScript Game Engine:** owns the client simulation state and gameplay rules.
- **Babylon.js:** visual rendering; it is not the source of truth for game rules or state.
- **Next.js application:** UI, navigation, and application integration.
- **PostgreSQL:** durable application data; it does not store transient render objects or animation state.

The Game Engine should not import React, Next.js UI modules, or Babylon.js. The renderer should consume engine state/events through an explicit interface. This keeps simulation testable without a browser canvas.

## 3. Python runtime constraints

Pyodide runs Python in the browser. The selected design uses a Web Worker so long-running player programs do not block the main UI thread.

The runtime must have explicit controls, including:

- execution timeout or instruction/step budget;
- maximum command count;
- bounded output size;
- cancellation/worker termination;
- runtime reset/reinitialization after unrecoverable errors;
- schema validation for messages crossing the Worker boundary;
- a restricted, documented game API.

A Web Worker is a responsiveness and execution-management boundary, not a complete security boundary. Client-side Python and JavaScript are under the player's control. The server must not trust client-submitted scores, completion flags, or world snapshots.

## 4. Trust boundary and result verification

The confirmed client-side Pyodide + TypeScript Game Engine design changes where gameplay is executed: the browser performs the interactive simulation. This must be reconciled with Verdant's existing **server-authoritative results** product principle.

For MVP:

- Client simulation results are provisional presentation/gameplay results.
- The client must not be allowed to directly set authoritative score or persisted completion status.
- The server must validate submissions before recording verified progress, scores, achievements, or leaderboard entries.
- A proposed approach is to share a deterministic TypeScript game core between browser and server and replay a submitted, bounded command/event log on the server from a trusted initial task state.
- A client command log is still untrusted input: the server must validate command order, allowed actions, task/version, resource limits, and goal conditions during replay.
- Replay validates that an action sequence satisfies game rules; by itself it does not prove that the player personally authored or executed the submitted Python source.

**Open architecture decision:** confirm the exact server-side verification model and threat level before implementing scoring/leaderboards. Do not treat a client-provided `completed: true`, score, or final World State as authoritative.

## 5. Backend and persistence — decisions still open

PostgreSQL is selected as the database. The following supporting choices have not yet been confirmed:

| Concern | Current status |
|---|---|
| Backend/API framework and hosting location | Open |
| Next.js Route Handlers vs. separate backend service | Open |
| ORM (e.g. Prisma or Drizzle) | Open |
| Authentication/session solution | Open |
| Database migration tooling | Open |
| Server-side game-result verification implementation | Open |
| Deployment and hosting platform | Open |

Next.js Route Handlers may be evaluated as a lightweight MVP API option, but they are not a confirmed decision yet.

## 6. Proposed module boundaries

The following is a logical organization proposal, not a committed repository scaffold:

```text
apps/
  web/                  # Next.js application, routes, UI

packages/
  game-core/            # TypeScript world model, actions, rules, simulation
  game-renderer/        # Babylon.js scene and rendering adapters
  python-runtime/       # Pyodide Worker, Python API, command bridge
  shared/               # Shared types and message schemas
  task-content/         # Mission/task definitions

database/
  migrations/           # To be selected with the ORM/database workflow

docs/
  architecture/         # Architecture diagrams and decision records
```

A monorepo/workspace manager has not yet been selected.

## 7. Key interfaces to define before implementation

### Python-to-engine command

Use structured, schema-validated messages rather than passing executable JavaScript functions across the Worker boundary.

Illustrative contract:

```ts
type GameCommand =
  | { type: "MOVE"; payload: { direction: "north" | "south" | "east" | "west" }; sequence: number }
  | { type: "HARVEST"; payload: Record<string, never>; sequence: number }
  | { type: "PLANT"; payload: { seed: string }; sequence: number }
  | { type: "WATER"; payload: Record<string, never>; sequence: number };
```

The final command set and Python API must be defined from the MVP mission design, not assumed from this illustrative example.

### Engine-to-renderer events

The engine should expose typed state snapshots and/or domain events. Babylon.js translates those into meshes, materials, and animations. Rendering frame rate must not determine simulation correctness.

## 8. Implementation implications

- Build and test the TypeScript Game Core independently of React and Babylon.js.
- Keep the Pyodide Worker separate from the UI main thread.
- Treat browser execution as untrusted and bounded.
- Make mission definitions versioned so server replay uses the same rules as the originating run.
- Keep task validation and authoritative score calculation on the server.
- Add integration tests proving the same initial state and accepted command sequence produce the same deterministic result in browser and server environments.

## 9. Decision status

### Confirmed by project owner
- Next.js + TypeScript
- Python as the player-facing programming language
- Pyodide in the browser
- TypeScript client-side Game Engine
- Babylon.js for 3D rendering
- CodeMirror 6
- PostgreSQL

### Proposed, not yet confirmed
- Pyodide inside a Web Worker
- A shared deterministic TypeScript Game Core for client simulation and server replay
- Next.js Route Handlers as the API layer
- Monorepo package boundaries shown above

### Still open
- ORM and migrations
- Authentication/session solution
- Exact backend/API deployment model
- Server-side verification protocol and anti-cheat requirements
- Workspace manager, package versions, CI/CD, and hosting

## 10. Relationship to the roadmap

This stack record updates the technology-selection status, but does not silently rewrite milestone scope. In particular, the earlier roadmap describes a project-defined safe command language and excludes arbitrary host-language code execution. The newly confirmed Python/Pyodide direction is a material change that must be reflected in the M2 runtime design and security acceptance criteria before implementation begins.

The roadmap and this document should be reconciled in a subsequent reviewed documentation change.
