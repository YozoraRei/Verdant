/** Helpers for the URL Supabase returns the browser to after Google sign-in. Pure functions: no DOM access. */

const ERROR_PARAMS = ["error", "error_code", "error_description"] as const;

function paramsOf(url: URL): URLSearchParams[] {
  // PKCE puts errors in the query string; the implicit flow puts them in the hash.
  return [url.searchParams, new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash)];
}

/** A player-readable message when the URL carries an OAuth error (for example the user cancelled), otherwise null. */
export function readOAuthError(url: URL): string | null {
  for (const params of paramsOf(url)) {
    const code = params.get("error_code") ?? params.get("error");
    if (!code) continue;
    const description = params.get("error_description");
    if (params.get("error") === "access_denied" || code === "access_denied") return "Google sign-in was cancelled. You can try again whenever you like.";
    return description ? `Google sign-in failed: ${description.replace(/\+/g, " ")}` : "Google sign-in failed. Please try again.";
  }
  return null;
}

/** The same URL (path + query + hash) with the OAuth error parameters removed, so a reload does not repeat the message. */
export function withoutOAuthError(url: URL): string {
  const next = new URL(url.href);
  for (const name of ERROR_PARAMS) next.searchParams.delete(name);
  if (next.hash) {
    const hash = new URLSearchParams(next.hash.slice(1));
    // Rewrite the hash only when it really carries error parameters; a plain "#section" anchor must stay untouched.
    if (ERROR_PARAMS.some(name => hash.has(name))) {
      for (const name of ERROR_PARAMS) hash.delete(name);
      const text = hash.toString();
      next.hash = text ? `#${text}` : "";
    }
  }
  return `${next.pathname}${next.search}${next.hash}`;
}
