# Verdant Python Runtime

Verdant runs CPython through Pyodide in a module Web Worker. The runtime is **preloaded in the background as soon as the game mounts** and kept alive between Runs. Player code is real Python; Game API calls look synchronous (`move(North)`, no `await`).

## Lifecycle: preload, run, stop, dispose

`PythonRuntimeController` separates four operations and two independent states.

| Operation | Effect |
| --- | --- |
| `preload()` | Starts the worker and Pyodide if needed. Idempotent: concurrent/repeated calls share one promise; a ready runtime resolves immediately; after a failure, calling it again retries with a fresh worker. |
| `run(code)` | Waits for the in-flight preload (or starts one), then runs `code` in a **new namespace** on the **same interpreter**. The worker is never terminated between Runs. |
| `stop()` | Ends the current program (also while Python waits for an animation, or while a Run is still waiting for preload). Keeps the interpreter and the load in progress. |
| `dispose()` | Terminates the worker and forgets the interpreter; for leaving the game. Cancels an in-flight preload; stale messages from the old worker are ignored. The controller can be preloaded again afterwards. |

*Runtime status* (`not-loaded → loading → ready | error`, `getRuntimeSnapshot()`/`subscribeRuntime`) describes the interpreter. *Execution state* (`idle/loading/running/completed/stopped/error`, `getSnapshot()`) describes the program. The editor footer shows both: "Python loading… / ready / unavailable [Retry]" and, separately, the program state ("Waiting for Python" only appears when Run was pressed before the runtime was ready).

React: `useDroneRuntime` mounts through `createRuntimeLifecycle`. Cleanup stops the program immediately but disposes the worker on the next macrotask; a Strict Mode remount in between cancels the disposal, so one worker is created and kept. Only a real unmount disposes it.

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

- The worker contains **no game logic**. Its Python bindings are generated from `GameApiRegistry.pythonManifest()` on every Run (`python-bootstrap.ts`).
- State is committed *before* the animation. Stop, timeout or a worker crash can therefore never leave drone/farm half-updated: a committed action stays committed, and the next action is never issued.
- Each Run gets a fresh Python namespace (restricted builtins, no imports). Drone, farm and progression state live on the main thread and persist across Runs.
- Stop/timeout wakes a worker that is blocked waiting for an animation, and raises `KeyboardInterrupt` inside Python so `except Exception` cannot swallow it.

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

- 500 *actions* and 10,000 *queries* per Run (`RunBudget`), 30 seconds per Run (a timeout is handled as a Stop).
- The editor shows `Actions: n`, the number of actions that completed successfully in the Run (dispatch and rejected calls do not count).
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

## Testing

- `pnpm --filter @verdant/web test` (`node --test`): unit tests plus CPython-backed end-to-end tests (`python-runtime-integration.test.ts`: real bootstrap, real controller/GameCore/RPC buffers; the interpreter is CPython, not Pyodide; they are skipped only when `python3` is absent).
- `apps/web/e2e/verify-runtime.mjs`: browser check of the real stack (Pyodide, Worker, SharedArrayBuffer, Babylon, editor Tab/autocomplete). Needs network and Playwright; see the file header. This is the only test that exercises Pyodide itself.
