# Verdant Python Runtime

## Current implementation slice

Verdant runs CPython through Pyodide in a module Web Worker. The worker is loaded lazily on the first Run and the Pyodide runtime is kept alive between runs.

The currently exposed Game API is intentionally small:

- `North`, `East`, `South`, `West`: direction constants.
- `move(direction)`: moves one tile and returns after the matching Babylon animation completes.

The initial editor sample uses regular Python control flow:

```python
for step in range(3):
    move(North)
    move(East)
```

Each Run receives a fresh Python namespace, so user variables and functions do not leak into the next run. The farm-side `DroneController` remains alive, so the drone position is preserved between runs.

`print()` output is forwarded to the editor console. User `import` / `from ... import ...` statements are currently rejected. Dynamic import/evaluation built-ins are removed from the execution namespace. Additional Game API functions will be introduced through task progression; farming functions are not exposed until the farm simulation implements their behavior.

## Why COOP/COEP headers are required

The Python API is synchronous from the player's perspective, while the browser renderer is asynchronous. To preserve TFWR-style code such as `move(North)` without requiring `await`, the Worker waits on a `SharedArrayBuffer` while the main thread completes the requested game action and animation.

This requires cross-origin isolation:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`

Vite dev and preview servers set these headers in `vite.config.ts`. The `public/_headers` file provides the same headers for static hosts that support the Netlify/Cloudflare Pages `_headers` convention. Configure equivalent response headers on any other production host.

## Runtime limits

- Maximum 500 Game API actions per Run.
- Maximum 30 seconds per Run.
- Stop uses Pyodide's interrupt buffer and wakes a Worker waiting for an animation response.
- The renderer completes or aborts the current animation before the next Python Game API call can proceed.

## Pyodide distribution

The Worker currently loads Pyodide 314.0.8 from jsDelivr. The first Run therefore requires network access to the Pyodide distribution. A self-hosted/cached distribution can replace the CDN URL later without changing the Game API contract.

## Security boundary

A Web Worker protects UI responsiveness; it is not a security sandbox. The import restrictions are a product/API policy for the learning environment, not a guarantee against a determined user modifying their browser or runtime. Never trust client-side game state, inventory, scores, or task completion as authoritative. Backend replay/validation remains a separate milestone.
