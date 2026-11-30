export const PYODIDE_VERSION = "314.0.8";
export const DEFAULT_PYODIDE_BASE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

/**
 * Where Pyodide is loaded from. Defaults to jsDelivr (which sends CORS + CORP headers, so it
 * works under COEP: require-corp). Set VITE_PYODIDE_BASE_URL (e.g. "/pyodide/") to self-host.
 * Always returns an absolute URL ending with "/".
 */
export function resolvePyodideBaseUrl(configured: string | undefined, origin: string): string {
  const raw = configured?.trim();
  if (!raw) return DEFAULT_PYODIDE_BASE_URL;
  const absolute = new URL(raw, origin).href;
  return absolute.endsWith("/") ? absolute : `${absolute}/`;
}

export function describePyodideLoadFailure(baseUrl: string, cause: unknown, selfOrigin: string): string {
  const detail = cause instanceof Error ? cause.message : String(cause);
  const crossOrigin = new URL(baseUrl).origin !== selfOrigin;
  const hints = crossOrigin
    ? [
        `Pyodide is loaded cross-origin from ${baseUrl}. Under COEP: require-corp the host must answer with CORS (Access-Control-Allow-Origin) or Cross-Origin-Resource-Policy: cross-origin.`,
        "If you are offline or the CDN is blocked, self-host Pyodide and set VITE_PYODIDE_BASE_URL=/pyodide/ (see docs/PYTHON_RUNTIME.md → Self-hosting Pyodide).",
      ]
    : [`Check that ${baseUrl}pyodide.mjs and pyodide.asm.wasm are served by this origin (docs/PYTHON_RUNTIME.md → Self-hosting Pyodide).`];
  return [`Could not load Pyodide ${PYODIDE_VERSION}: ${detail}`, ...hints.map(line => `• ${line}`)].join("\n");
}
