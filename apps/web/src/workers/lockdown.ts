/**
 * Removes capabilities from the Worker's global scope once Pyodide has loaded. User Python can reach `js`
 * (Python is not a sandbox), so what matters is what `js` can reach. Defence in depth: the browser-enforced
 * boundary is the Worker's Content-Security-Policy and the main thread's message validation.
 */
export const BLOCKED_GLOBALS = [
  "fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "EventSource", "importScripts",
  "Worker", "SharedWorker", "BroadcastChannel", "indexedDB", "caches", "cookieStore", "navigator", "FontFace", "fonts",
  "postMessage", "addEventListener", "removeEventListener", "dispatchEvent", "onmessage", "close",
] as const;

/** Throws if any capability survives, so the runtime fails closed. */
export function lockdownScope(scope: object, names: readonly string[] = BLOCKED_GLOBALS): void {
  for (const name of names) {
    // Shadow the global and its own prototypes, but never EventTarget.prototype or Object.prototype:
    // those are shared with AbortSignal and friends, which the Drone scheduler depends on.
    for (let level: object | null = scope; level && level !== Object.prototype && level !== EventTarget.prototype; level = Object.getPrototypeOf(level) as object | null) {
      if (level !== scope && !Object.prototype.hasOwnProperty.call(level, name)) continue;
      Object.defineProperty(level, name, { value: undefined, writable: false, enumerable: false, configurable: false });
    }
    if ((scope as Record<string, unknown>)[name] !== undefined) throw new Error(`Could not lock down "${name}" in the Python worker.`);
  }
}
