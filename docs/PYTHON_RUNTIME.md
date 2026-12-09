# Verdant Python Runtime

Verdant runs CPython through Pyodide in a root module Web Worker. The root runtime is preloaded in the background as soon as the game mounts and kept alive between Runs.

Normal Runs use one shared Pyodide interpreter for the root Drone and all spawned Drone tasks. The Worker drives Python generator continuations produced by the AST compiler; player code remains ordinary synchronous-looking Python with no `async def` or `await`.

Step mode remains on the legacy Worker-per-Drone compatibility path and blocking SharedArrayBuffer RPC. It pauses after each Game API call and retains the three-Drone cap.

## Lifecycle: preload, run, stop, dispose

`PythonRuntimeController` separates interpreter lifecycle from execution lifecycle.

| Operation | Effect |
| --- | --- |
| `preload()` | Starts the root Worker and Pyodide if needed. Idempotent: concurrent/repeated calls share one promise; a ready runtime resolves immediately; after a failure, calling it again retries with a fresh Worker. |
| `run(code)` | Waits for preload, then runs `code` in a fresh restricted namespace on the same root interpreter. Normal Runs use the shared cooperative scheduler. |
| `stop()` | Cancels the root task, descendants and pending Game Core work. The interpreter remains loaded for the next Run. |
| `dispose()` | Terminates the root Worker and forgets its interpreter; used when leaving the game. Cancels an in-flight preload and ignores stale messages. The controller can be preloaded again afterwards. |

Runtime status (`not-loaded → loading → ready | error`, `getRuntimeSnapshot()`/`subscribeRuntime`) describes the interpreter. Execution state (`idle/loading/running/completed/stopped/error`, `getSnapshot()`) describes the current Run.

React's `useDroneRuntime` stores one runtime lifecycle instance for the hook lifetime. Effect cleanup stops the program immediately but defers Worker disposal to the next macrotask; React Strict Mode's simulated cleanup/setup reuses that lifecycle instance and cancels the pending disposal. Only a real unmount disposes the Worker.

## Normal cooperative call flow

```
Python task (shared Pyodide Worker)
  -> transformed Game API call yields an instruction
  -> CooperativeDroneScheduler suspends that task
  -> cooperative message carries Run ID + Drone ID + API args
  -> main thread calls GameCore with that Drone's controller and RunBudget
  -> Game Core validates, commits state and runs the animation
  -> response is posted back to the Worker
  -> Python generator resumes with the result
```

- API requests are dispatched through a FIFO queue, one at a time, preserving Game Core commit order.
- While one task waits for a response or animation, other ready tasks can execute pure Python and reach their own yield points.
- The scheduler also yields at injected checkpoints in `for` and `while` loop bodies.
- Spawned Python functions, imported module objects, nested closures, local frames, shared globals, arguments and return values remain inside the same interpreter. They are not copied through JSON between Drones.
- Every Game API request carries an explicit Drone ID. Game Core uses the matching Drone controller and per-Drone RunBudget.
- Stop/failure aborts in-flight Game Core work, closes Python continuations and cascades cancellation to descendants. Already committed game state remains committed.

**Preemption limitation:** a single expensive synchronous expression, comprehension/generator expression or native operation can still occupy one Worker turn until it returns. The scheduler is cooperative, not a hard real-time interrupt mechanism.

## Step mode compatibility path

Step mode still uses the legacy synchronous RPC protocol:

```
Python in a Worker
  -> rpc("harvest")
  -> blocks on SharedArrayBuffer
  -> main thread validates/commits/animates through GameCore
  -> response wakes the Worker
  -> Step gate pauses until the user presses Step again
```

Each spawned Drone in Step mode still receives its own Worker and Pyodide interpreter. The legacy path retains serialized function/global behavior and a three-total-Drone cap. The Step button pauses after each Game API call and its animation; it is not a source-line debugger.

## Workspace script imports and function semantics

Normal cooperative Runs compile the workspace modules as a call graph before execution. Both forms are supported:

```python
from helpers import work
child = spawn_drone(work)
wait_for(child)
```

```python
import helpers
child = spawn_drone(helpers.work)
wait_for(child)
```

- Imported modules are cached once per Run. Repeated imports return the same module object.
- A spawned function retains its original module globals. Mutable globals within a module are shared by all tasks using that module.
- Nested functions with unique names can be transformed. Their closure cells and local execution frames remain alive across API suspension.
- `wait_for(handle)` suspends only its caller and returns the actual Python result. Repeated waits reuse the same result object.
- `has_finished(handle)` remains non-blocking.

The current compiler rejects `async def`, `await`, player-written `yield`/`yield from`, class methods that require suspension, imports outside module scope, lambdas/comprehensions containing suspension, API calls in decorators/default expressions, and imports that shadow Game API names. Dynamic aliases and arbitrary metaprogramming are not inferred. Error line mapping through the AST-unparsed source is not exact yet.

Step mode retains the old serialized-function path and does not provide the shared interpreter semantics above.

## Validation pipeline and Run budget

For every call, `GameCore.call` runs the existing validation/commit pipeline:

1. The API exists.
2. It is unlocked.
3. Argument count and values are valid.
4. API-specific validation passes (entity/target unlocks and hard farm errors).
5. The per-Drone RunBudget is charged.
6. The handler commits state atomically and game time advances.
7. The animation plays and can be aborted; an animation failure does not roll back a committed action.
8. The result is returned to the suspended Python task.

Calls rejected before budget charging do not consume budget. A valid but unsuccessful action (for example, harvesting an unripe tile and receiving `False`) still takes game time and is charged.

- Each Drone has its own RunBudget: 500 actions and 10,000 queries per Run.
- The editor's `Actions: n` counter reports action state changes committed by all Drones in the current Run. An action whose animation fails still counts because state and budget were already committed; rejected calls and queries do not count.
- Normal cooperative Runs have a logical cap of eight total Drones. Step mode remains capped at three.

## Cross-origin isolation (COOP/COEP)

Pyodide interruption and Step mode use `SharedArrayBuffer`, which browsers only provide when the top-level document and the Worker script are served with:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

over a secure context (`https://`, `http://localhost`, `http://127.0.0.1`).

### What the app tells you

When Run is pressed and the page is not isolated, the runtime reads the real response headers of the page (HEAD request) and reports what is wrong: missing COOP, missing COEP, wrong values, insecure context (for example a LAN IP), iframe embedding, or headers present but still not isolated. In `pnpm dev` it also logs the environment to the console.

### Development, preview, production

| Environment | How headers are set |
| --- | --- |
| `pnpm dev` | `apps/web/vite.config.ts`: first-in-line middleware (`config/cross-origin-isolation.ts`) plus `server.headers` |
| `pnpm preview` | Same middleware via `configurePreviewServer`, plus `preview.headers` |
| Netlify, Cloudflare Pages | `apps/web/public/_headers` (copied into `dist/`) |
| Vercel | `vercel.json`: catch-all COOP/COEP headers |
| nginx | `add_header Cross-Origin-Opener-Policy same-origin always;` and `add_header Cross-Origin-Embedder-Policy require-corp always;` in the `server` block |
| GitHub Pages | Cannot set custom headers; use another host (a service-worker shim is possible but is not provided) |

`_headers` is not a universal mechanism: it only works on Netlify and Cloudflare Pages. Headers must cover the hashed Worker file under `/assets/` too (use a catch-all rule); a Worker script without COEP is refused by the browser when the page uses `require-corp`.

Verify deployment in DevTools → Network → the document and Worker requests, and check `crossOriginIsolated === true` in the console.

### Third-party resources under COEP

`require-corp` blocks cross-origin subresources that answer neither with CORS nor with `Cross-Origin-Resource-Policy: cross-origin`. Pyodide is loaded by `import()` + `fetch` (CORS mode) from jsDelivr, which sends CORS headers. If a CDN does not, loading fails with a message explaining CORS/CORP and the self-hosting option.

### Self-hosting Pyodide

1. Download the Pyodide 314.0.8 distribution (the `full` directory) and place it in `apps/web/public/pyodide/` (at least `pyodide.mjs`, `pyodide.asm.js`, `pyodide.asm.wasm`, `python_stdlib.zip`, `pyodide-lock.json`).
2. Set `VITE_PYODIDE_BASE_URL=/pyodide/` (for example in `apps/web/.env.local`).

Same-origin files satisfy COEP automatically and make the app work offline.

## Security boundary

A Web Worker protects UI responsiveness; it is not a security sandbox. Import restrictions (AST check plus removed `__import__`, `eval`, `exec`, `compile`, `open`, `input`) are product policy, not a guarantee against a determined user. Never trust client-side game state, inventory, scores or unlocks as authoritative; backend replay/validation is a separate milestone.

## Stop recovery

- Stop is idempotent: repeated clicks do not send repeated cancellation work for the same Run.
- A running Worker has 1.5 seconds to acknowledge Stop. If it does not, the controller terminates that Worker, releases the Run and preloads a fresh interpreter in the background.
- Normal cooperative Stop cancels the scheduler and pending API work while keeping the loaded interpreter. Step mode also wakes the blocking RPC and Step pause gate.

## Default showcase

The initial editor program demonstrates the current cooperative runtime: Garden and Care run with a one-plot trailing gap; Pen and Butcher work concurrently with per-pen capacity waits; an 8x8 maze is created east of the farm and solved by a separately spawned Drone. This is a manual smoke-run candidate, not evidence of successful runtime verification.

## Verification status

The cooperative scheduler tests have been added to the package test script, but no build, typecheck or tests were run in this continuation. Manual browser verification remains outstanding.

See [Multiple Drones](MULTIPLE-DRONES.md) for player API semantics, fleet caps, scheduling and current Python subset limitations.
