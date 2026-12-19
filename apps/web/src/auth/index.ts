import { useSyncExternalStore } from "react";
import { createAuthStore, type AuthState } from "./auth-store.ts";
import { supabase } from "./supabase-client.ts";

const redirectTo = import.meta.env.VITE_AUTH_REDIRECT_URL?.trim() || `${window.location.origin}/`;

/** One store, one Supabase auth listener, created when this module loads (before React renders) so session restore starts immediately. */
export const authStore = createAuthStore({
  client: supabase,
  redirectTo,
  storage: window.sessionStorage,
  guestStorage: window.localStorage,
  location: () => new URL(window.location.href),
  replaceUrl: relativeUrl => window.history.replaceState(window.history.state, "", relativeUrl),
});
void authStore.start();

// Returning from Google via the back button restores this page frozen in "signing in"; unfreeze it.
window.addEventListener("pageshow", event => { if (event.persisted) authStore.resetSigningIn(); });
// Avoid a second listener when Vite hot-reloads this module in development.
import.meta.hot?.dispose(() => authStore.destroy());

export type Auth = AuthState & { login: () => void; logout: () => Promise<void>; startGuest: () => void; endGuest: () => void; retryProfile: () => void; clearError: () => void };

const actions = {
  login: () => void authStore.login(),
  logout: () => authStore.logout(),
  startGuest: () => authStore.startGuest(),
  endGuest: () => authStore.endGuest(),
  retryProfile: () => authStore.retryProfile(),
  clearError: () => authStore.clearError(),
};

/** Centralised authentication state for React components. */
export function useAuth(): Auth {
  const state = useSyncExternalStore(authStore.subscribe, authStore.getState);
  return { ...state, ...actions };
}
