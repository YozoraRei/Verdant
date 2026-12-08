# Verdant Python Runtime

Verdant runs CPython through Pyodide in a root module Web Worker. The root runtime is **preloaded in the background as soon as the game mounts** and kept alive between Runs. Every spawned Drone receives an additional module Worker and its own Pyodide interpreter. Player code is real Python; Game API calls look synchronous (`move(North)`, no `await`).

## Lifecycle: preload, run, stop, dispose

`PythonRuntimeController` separates four operations and two independent states.

| Operation | Effect |
| --- | --- |
| `preload()` | Starts the worker and Pyodide if needed. Idempotent: concurrent/repeated calls share one promise; a ready runtime resolves immediately; after a failure, calling it again retries with a fresh worker. |
| `run(code)` | Waits for the in-flight preload (or starts one), then runs `code` in a **new namespace** on the **same root interpreter**. The root worker is reused between Runs. |
| `stop()` | Ends the current program and all spawned Drones (also while Python waits for an API response, or while a Run is still waiting for preload). Keeps the root interpreter and its load in progress. |
| `dispose()` | Terminates the root worker and all child workers and forgets their interpreters; for leaving the game. Cancels an in-flight preload; stale messages from old workers are ignored. The controller can be preloaded again afterwards. |

*Runtime status* (`not-loaded → loading → ready | error`, `getRuntimeSnapshot()`/`subscribeRuntime`) describes the interpreter. *Execution state* (`idle/loading/running/completed/stopped/error`, `getSnapshot()`) describes the program. The editor footer shows both: "Python loading… / ready / unavailable [Retry]" and, separately, the program state ("Waiting for Python" only appears when Run was pressed before the runtime was ready).

React: `useDroneRuntime` stores one `createRuntimeLifecycle` instance for the lifetime of the hook. Effect cleanup stops the program immediately but defers worker disposal to the next macrotask; React Strict Mode's simulated cleanup/setup reuses that same lifecycle instance and cancels the pending disposal. Only a real unmount disposes the worker.

## How a call flows

```
Python (worker)  ->  rpc("harvest")  --postMessage-->  main thread
   blocks on SharedArrayBuffer                          GameCore.call():
                                                          1. API exists?      (unknown_api)
                                                          2. unlocked?        (locked)
                                                          3. arguments valid? (bad_arguments)
                                                          4. Run budget left? (limit_exceeded)
                                                          5. handler checks + COMMITS state atomically
                                                          6. farm time advances by the API's tick cost
                                                          7. waits for the animation (abortable)
   resumes with the reply   <--  JSON in shared buffer  <-- 8. replies
```

- A boundary-crossing move keeps toroidal game-state semantics and uses the same point-to-point easing and duration as an ordinary `move()`. The original Drone animates directly from its current tile back to the wrapped destination; the Python call waits for this movement. Spawned Drones have independent workers and rendered meshes; their movement animates on their own meshes without using the original Drone animation channel. Workers contain **no game logic**. Their Python bindings are generated from `GameApiRegistry.pythonManifest()` (`python-bootstrap.ts`).
- State is committed *before* the animation. Stop, timeout or a worker crash can therefore never leave drone/farm half-updated: a committed action stays committed, and the next action is never issued.
- Each Run gets a fresh Python namespace (restricted builtins, workspace-script imports only). Imported modules are cached for that Run and initialized once; external libraries are unavailable. Every spawned Drone gets its own namespace, Pyodide Worker and RunBudget. Drone positions/controllers are independent; FarmState and ProgressionState remain shared and authoritative on the main thread.
- Stop/timeout wakes a worker that is blocked waiting for an animation, and raises `KeyboardInterrupt` inside Python so `except Exception` cannot swallow it.

## Workspace script imports

Scripts in the editor can import one another with ordinary absolute Python imports, for example:

```python
# main.py
def go_to(x, y):
    # helper implementation
    ...

def main():
    # gameplay that should run only when main.py is Run directly
    go_to(5, 5)

if __name__ == "__main__":
    main()
```

A second script can then use the helper without starting the farm tour:

```python
from main import go_to

go_to(5, 5)
```

The worker executes an imported script in a module namespace where `__name__` is the script's module name (for example, `"main"`). Directly running the selected editor script uses `__name__ == "__main__"`. As in standard Python, importing a module still executes its top-level statements; put gameplay inside functions and call the entry point under the `__main__` guard. Imports are limited to other scripts in the current workspace, and a module is initialized at most once per Run.

## Validation pipeline and Run budget

For every call `GameCore.call` runs, in this order, stopping at the first failure:

1. the API exists (`unknown_api`)
2. it is unlocked (`locked`)
3. argument count/values are valid (`bad_arguments`)
4. the API's own `validate` hook passes: entity/target unlocks, hard farm errors (`locked`, …)
5. **Run budget is charged** (`limit_exceeded` if exhausted)
6. the handler commits state atomically; game time advances
7. the animation plays (abortable); a failing animation is reported as `animation_failed`, the committed state and the single charge stand
8. the result is sent to Python

Calls rejected at steps 1–4 never consume budget. An action that is valid but unsuccessful (`harvest()` on an unripe tile returns `False`) is a real action: it takes game time and is charged, otherwise `while not harvest(): pass` would spin forever for free.

## Runtime limits

- 500 *actions* and 10,000 *queries* per Drone Run (`RunBudget`). Ordinary API RPC calls have a 30-second response timeout; `wait_for()` intentionally waits without that timeout until the target Drone completes.
- The editor shows `Actions: n`, the number of action state changes committed by all Drones in the current Run, and `Drones: n` while child Drones are active. An action whose animation fails still counts because the game state and budget were already committed; rejected calls and queries do not count.
- Rejected calls (locked, bad arguments) do not consume the budget.

## Cross-origin isolation (COOP/COEP)

The synchronous API needs `SharedArrayBuffer`, which browsers only provide when the **top-level document and the worker script** are served with:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

over a secure context (`https://`, `http://localhost`, `http://127.0.0.1`).

### What the app tells you

When Run is pressed and the page is not isolated, the runtime reads the real response headers of the page (HEAD request) and reports exactly what is wrong: missing COOP, missing COEP, wrong values, insecure context (e.g. a LAN IP), iframe embedding, or "headers present but still not isolated". In `pnpm dev` it also logs the environment to the console.

### Development, preview, production

| Environment | How headers are set |
| --- | --- |
| `pnpm dev` | `apps/web/vite.config.ts`: a first-in-line middleware (`config/cross-origin-isolation.ts`) plus `server.headers` |
| `pnpm preview` | same middleware via `configurePreviewServer`, plus `preview.headers` |
| Netlify, Cloudflare Pages | `apps/web/public/_headers` (copied into `dist/`) |
| Vercel | `vercel.json`: `{"headers":[{"source":"/(.*)","headers":[{"key":"Cross-Origin-Opener-Policy","value":"same-origin"},{"key":"Cross-Origin-Embedder-Policy","value":"require-corp"}]}]}` |
| nginx | `add_header Cross-Origin-Opener-Policy same-origin always;` and `add_header Cross-Origin-Embedder-Policy require-corp always;` in the `server` block |
| GitHub Pages | cannot set custom headers; use another host (a service-worker shim is possible but is not provided) |

`_headers` is **not** a universal mechanism: it only works on Netlify and Cloudflare Pages. The repository does not contain any other hosting configuration, so the production platform is not decided in code; configure the headers on whichever host is used. Headers must cover the hashed worker file under `/assets/` too (use a catch-all rule); a worker script without COEP is refused by the browser when the page uses `require-corp`.

Verify any deployment in DevTools → Network → the document request, and `crossOriginIsolated === true` in the console.

### Third-party resources under COEP

`require-corp` blocks cross-origin subresources that answer neither with CORS nor with `Cross-Origin-Resource-Policy: cross-origin`. Pyodide is loaded by `import()` + `fetch` (CORS mode) from jsDelivr, which sends CORS headers, so it is allowed. If a CDN does not, loading fails with a message explaining CORS/CORP and the self-hosting option.

### Self-hosting Pyodide

1. Download the Pyodide 314.0.8 distribution (the `full` directory) and place it in `apps/web/public/pyodide/` (at least `pyodide.mjs`, `pyodide.asm.js`, `pyodide.asm.wasm`, `python_stdlib.zip`, `pyodide-lock.json`).
2. Set `VITE_PYODIDE_BASE_URL=/pyodide/` (e.g. in `apps/web/.env.local`).

Same-origin files satisfy COEP automatically and make the app work offline.

## Security boundary

A Web Worker protects UI responsiveness; it is not a security sandbox. Import restrictions (AST check + removed `__import__`, `eval`, `exec`, `compile`, `open`, `input`) are product policy, not a guarantee against a determined user. Never trust client-side game state, inventory, scores or unlocks as authoritative; backend replay/validation is a separate milestone.

## Manual verification

Automated unit and browser test files were removed in the sandbox changes merged into `main` by PR #5. The current repository has no automated test files, E2E script or test package command. The default in-game Python program is only a manual smoke-run candidate; it is not evidence of a successful test and still requires browser verification.



## Stop recovery and Step mode

- Stop is idempotent: repeated clicks do not send repeated cancellation work for the same Run.
- A running worker has 1.5 seconds to acknowledge Stop. If it does not, the controller terminates that worker, releases the Run, and automatically preloads a fresh interpreter in the background. The next Run can reuse it without reloading the page. This is an exceptional recovery path; normal Stop keeps the existing interpreter.
- Stop wakes both the Game API RPC wait and a Step-mode pause gate. The normal worker acknowledgement path keeps the loaded interpreter; only an unresponsive worker is replaced.
- The Step button starts a stepped Run and pauses after each Game API call has completed, including its animation. Press Step again to resume through the next Game API call. Pure Python statements between Game API calls execute until the next API call; this is not a source-line debugger. Press Stop to leave Step mode.
- Wrapped movement uses the same point-to-point easing and duration as ordinary `move()`. The original Drone animates to the wrapped destination; spawned Drones are represented by independent meshes and update their positions as their own API calls commit.

## Default sandbox script

The initial editor program is a manual gameplay smoke-run, not an automated test suite. It visits the current plantable entities (Grass, Bush, Tree, Carrot, Pumpkin, Sunflower and Cactus), uses the sandbox fertilizer stock to mature them, harvests them, and prints basic Python calculations. All research nodes and a large starter inventory are temporarily enabled in `useDroneRuntime.ts` / `progression-state.ts`; comments at those locations mark the values and unlock behavior as temporary. Restore and rebalance the TFWR economy before introducing player progression.

## Multiple Drone execution

See [Multiple Drones](MULTIPLE-DRONES.md) for API semantics, worker isolation, shared farm state, race behavior and current serialization/cap limits. The current cap is two simultaneous Drones; Megafarm upgrade levels are not implemented.