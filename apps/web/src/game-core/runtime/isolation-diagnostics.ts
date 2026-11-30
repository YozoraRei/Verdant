/**
 * Explains *why* the page is not cross-origin isolated. SharedArrayBuffer (needed for the
 * synchronous Python Game API) only exists when the top-level document is served with
 * COOP: same-origin and COEP: require-corp over a secure context.
 */
export type DocumentIsolationHeaders = Readonly<{ coop: string | null; coep: string | null }>;

export type IsolationEnvironment = Readonly<{
  crossOriginIsolated: boolean;
  sharedArrayBuffer: boolean;
  secureContext: boolean;
  protocol: string;
  hostname: string;
  topLevel: boolean;
  mode: "development" | "production" | "test";
  /** Headers of the document response, or null when they could not be read. */
  headers: DocumentIsolationHeaders | null;
}>;

export type IsolationCause =
  | "ok"
  | "insecure-context"
  | "embedded-frame"
  | "missing-coop"
  | "missing-coep"
  | "missing-both"
  | "wrong-header-values"
  | "headers-ok-but-not-isolated"
  | "headers-unreadable";

export type IsolationReport = Readonly<{
  ok: boolean;
  cause: IsolationCause;
  message: string;
  advice: readonly string[];
}>;

export const REQUIRED_COOP = "same-origin";
export const REQUIRED_COEP = "require-corp";

const HOSTING_ADVICE = "Production: configure these response headers on the host (see docs/PYTHON_RUNTIME.md → Deployment). public/_headers only works on Netlify and Cloudflare Pages.";

export function diagnoseIsolation(env: IsolationEnvironment): IsolationReport {
  if (env.crossOriginIsolated && env.sharedArrayBuffer) {
    return { ok: true, cause: "ok", message: "Cross-origin isolation is active.", advice: [] };
  }
  const where = env.mode === "development" ? "Vite dev server (pnpm dev)" : env.mode === "production" ? "production host" : "this environment";
  const fail = (cause: IsolationCause, summary: string, advice: string[]): IsolationReport => ({
    ok: false,
    cause,
    message: `Python runtime needs cross-origin isolation, but ${summary} (crossOriginIsolated=${env.crossOriginIsolated}, SharedArrayBuffer=${env.sharedArrayBuffer ? "available" : "unavailable"}, ${where}).`,
    advice,
  });

  if (!env.secureContext) {
    return fail("insecure-context", `this page is not a secure context (${env.protocol}//${env.hostname})`, [
      "Open Verdant from http://localhost, http://127.0.0.1, or an https:// URL. LAN IPs and plain-http hostnames are never cross-origin isolated.",
    ]);
  }
  if (!env.topLevel) {
    return fail("embedded-frame", "Verdant is running inside an iframe", [
      "Open Verdant as a top-level page. An embedding page must itself be isolated and grant it permission; embedded previews usually cannot.",
    ]);
  }

  const headers = env.headers;
  if (headers === null) {
    return fail("headers-unreadable", "the page's response headers could not be read", [
      `Check the document response in DevTools → Network: it must contain Cross-Origin-Opener-Policy: ${REQUIRED_COOP} and Cross-Origin-Embedder-Policy: ${REQUIRED_COEP}.`,
      HOSTING_ADVICE,
    ]);
  }
  const coopOk = headers.coop?.trim().toLowerCase() === REQUIRED_COOP;
  const coepOk = headers.coep?.trim().toLowerCase() === REQUIRED_COEP;
  if (!coopOk && !coepOk) {
    return fail("missing-both", `the page was served without Cross-Origin-Opener-Policy (got ${show(headers.coop)}) and Cross-Origin-Embedder-Policy (got ${show(headers.coep)})`, [
      `Serve the HTML document with Cross-Origin-Opener-Policy: ${REQUIRED_COOP} and Cross-Origin-Embedder-Policy: ${REQUIRED_COEP}.`,
      "Development/preview: restart pnpm dev / pnpm preview after changing apps/web/vite.config.ts; a proxy or tunnel in front of Vite may be stripping the headers.",
      HOSTING_ADVICE,
    ]);
  }
  if (!coopOk) {
    return fail("missing-coop", `Cross-Origin-Opener-Policy is ${show(headers.coop)} instead of ${REQUIRED_COOP}`, [
      `Set Cross-Origin-Opener-Policy: ${REQUIRED_COOP} on the HTML document.`, HOSTING_ADVICE,
    ]);
  }
  if (!coepOk) {
    return fail("missing-coep", `Cross-Origin-Embedder-Policy is ${show(headers.coep)} instead of ${REQUIRED_COEP}`, [
      `Set Cross-Origin-Embedder-Policy: ${REQUIRED_COEP} on the HTML document.`, HOSTING_ADVICE,
    ]);
  }
  return fail("headers-ok-but-not-isolated", "both headers are present but the browser still reports no isolation", [
    "Hard-reload the tab (a cached document may predate the headers) and check that no extension or intermediate page opened Verdant via window.open without COOP.",
    "Try a Chromium-based browser or Firefox; Safari's support for cross-origin isolation is limited.",
  ]);
}

export function formatIsolationError(report: IsolationReport): string {
  return [report.message, ...report.advice.map(line => `• ${line}`)].join("\n");
}

function show(value: string | null): string {
  return value === null ? "missing" : `"${value}"`;
}

/** Reads the real headers of the current document with a HEAD request. Never throws. */
export async function probeDocumentHeaders(
  fetchFn: typeof fetch,
  url: string,
): Promise<DocumentIsolationHeaders | null> {
  try {
    const response = await fetchFn(url, { method: "HEAD", cache: "no-store" });
    return {
      coop: response.headers.get("cross-origin-opener-policy"),
      coep: response.headers.get("cross-origin-embedder-policy"),
    };
  } catch {
    return null;
  }
}

type GlobalLike = {
  crossOriginIsolated?: boolean;
  SharedArrayBuffer?: unknown;
  isSecureContext?: boolean;
  location?: { protocol: string; hostname: string; href: string };
  top?: unknown;
  self?: unknown;
};

/** Collects what the current context can tell us synchronously (headers excluded). */
export function readIsolationEnvironment(
  scope: GlobalLike = globalThis as GlobalLike,
  mode: IsolationEnvironment["mode"] = "production",
): Omit<IsolationEnvironment, "headers"> {
  return {
    crossOriginIsolated: scope.crossOriginIsolated === true,
    sharedArrayBuffer: typeof scope.SharedArrayBuffer !== "undefined",
    secureContext: scope.isSecureContext !== false,
    protocol: scope.location?.protocol ?? "unknown:",
    hostname: scope.location?.hostname ?? "unknown",
    topLevel: scope.top === undefined || scope.top === scope.self,
    mode,
  };
}
