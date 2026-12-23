/**
 * Headers that make the page cross-origin isolated, which the synchronous Python Game API
 * (SharedArrayBuffer) requires. They must be on the HTML document AND on the worker script.
 */
export const CROSS_ORIGIN_ISOLATION_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
} as const;

type HeaderTarget = { setHeader(name: string, value: string): unknown };

export function applyCrossOriginIsolationHeaders(response: HeaderTarget): void {
  for (const [name, value] of Object.entries(CROSS_ORIGIN_ISOLATION_HEADERS)) response.setHeader(name, value);
}

/** Connect-style middleware: sets the headers on every response, before anything else can answer. */
export function crossOriginIsolationMiddleware(request: unknown, response: HeaderTarget, next: () => void): void {
  applyCrossOriginIsolationHeaders(response);
  if ((request as { url?: string } | null)?.url?.includes("python-runtime.worker")) response.setHeader("Content-Security-Policy", WORKER_CSP);
  next();
}

/** CSP of the Python Worker script: it may only talk to this origin and the Pyodide CDN, and may not eval JavaScript. */
export const WORKER_CSP = "default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src 'self' https://cdn.jsdelivr.net";
