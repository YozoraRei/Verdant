import { authStore } from "./index.ts";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

/**
 * fetch() against the FastAPI backend with the player's Supabase access token attached.
 * The backend verifies the token and derives the user id from it; never send a user id as proof of identity.
 * A 401 is retried once with a freshly fetched token; if it persists the local session is ended.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = async () => {
    const token = await authStore.getAccessToken();
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`${API_BASE}${path}`, { ...init, headers });
  };
  const response = await send();
  // Guest mode has no bearer token by design; a protected endpoint's 401 is not an expired account session.
  if (response.status !== 401 || authStore.getState().guest) return response;
  const retry = await send();
  if (retry.status === 401 && !authStore.getState().guest) await authStore.sessionRejected();
  return retry;
}
