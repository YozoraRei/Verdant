import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { readOAuthError, withoutOAuthError } from "./oauth-callback.ts";

/** The player profile row (see supabase/migrations). Created by the database, read here under Row Level Security. */
export interface Profile {
  id: string;
  display_name: string | null;
  email: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthState {
  /** False when the Supabase environment variables are missing: sign-in is unavailable, nothing is simulated. */
  configured: boolean;
  /** True when the visitor chose local Guest mode; it is never a Supabase identity. */
  guest: boolean;
  /** True until the stored session has been restored (and, for a signed-in user, the profile has been loaded or has failed). */
  loading: boolean;
  /** True from clicking sign-in until the browser leaves for Google. Used to ignore duplicate clicks. */
  signingIn: boolean;
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  error: string | null;
}

type Result<T> = { data: T; error: { message: string } | null };

/** The slice of the Supabase client the store uses, so tests can supply a fake. */
export interface AuthClientLike {
  auth: {
    getSession(): Promise<Result<{ session: Session | null }>>;
    onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void): { data: { subscription: { unsubscribe(): void } } };
    signInWithOAuth(credentials: { provider: "google"; options: { redirectTo: string; queryParams?: Record<string, string> } }): Promise<Result<unknown>>;
    signOut(options?: { scope?: "local" | "global" | "others" }): Promise<{ error: { message: string } | null }>;
  };
  rpc(fn: "ensure_my_profile"): PromiseLike<Result<Profile | null>>;
}

export interface AuthStoreDeps {
  client: AuthClientLike | null;
  redirectTo: string;
  /** sessionStorage-like; remembers that this tab started a sign-in so the player can be let in automatically on return. */
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** Persistent, browser-local marker for Guest mode; separate from Supabase's session storage. */
  guestStorage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  location: () => URL;
  replaceUrl: (relativeUrl: string) => void;
}

const PENDING_KEY = "verdant:oauth-pending";
const GUEST_KEY = "verdant:guest-mode";

function readGuestMode(storage: AuthStoreDeps["guestStorage"]): boolean {
  try { return storage.getItem(GUEST_KEY) === "1"; } catch { return false; }
}

export function createAuthStore(deps: AuthStoreDeps) {
  const { client } = deps;
  let state: AuthState = { configured: client !== null, guest: readGuestMode(deps.guestStorage), loading: client !== null, signingIn: false, user: null, session: null, profile: null, error: client ? null : "Sign-in is not configured for this build yet." };
  const listeners = new Set<() => void>();
  let unsubscribeAuth: (() => void) | null = null;
  let started = false;
  let profileUserId: string | null = null;     // user whose profile is loaded or loading
  let profileRequest = 0;                      // guards against out-of-order profile responses
  let initialUrlError: string | null = null;

  const set = (patch: Partial<AuthState>) => {
    state = { ...state, ...patch };
    listeners.forEach(listener => listener());
  };

  async function loadProfile(userId: string) {
    if (!client) return;
    const request = ++profileRequest;
    profileUserId = userId;
    set({ loading: true });
    try {
      const { data, error } = await client.rpc("ensure_my_profile");
      if (request !== profileRequest) return;           // user changed or signed out meanwhile
      if (error || !data) {
        set({ loading: false, profile: null, error: `Could not load your player profile${error ? `: ${error.message}` : "."}` });
        profileUserId = null;                            // allow a retry
        return;
      }
      set({ loading: false, profile: data, error: null });
    } catch (cause) {
      if (request !== profileRequest) return;
      profileUserId = null;
      set({ loading: false, profile: null, error: `Could not load your player profile: ${cause instanceof Error ? cause.message : "network error"}` });
    }
  }

  function applySession(session: Session | null) {
    const user = session?.user ?? null;
    if (!user) {
      profileRequest++;                                  // cancel any in-flight profile request
      profileUserId = null;
      set({ session: null, user: null, profile: null, guest: readGuestMode(deps.guestStorage), loading: false, signingIn: false });
      return;
    }
    const needsProfile = profileUserId !== user.id;
    // A real account takes precedence over the local Guest marker. Data migration is handled separately.
    try { deps.guestStorage.removeItem(GUEST_KEY); } catch { /* local storage may be unavailable */ }
    set({ session, user, guest: false, signingIn: false, ...(needsProfile ? { loading: true } : {}) });
    if (needsProfile) {
      // Not inside the Supabase callback: calling Supabase from within onAuthStateChange can deadlock its session lock.
      setTimeout(() => { if (state.user?.id === user.id) void loadProfile(user.id); }, 0);
    }
  }

  async function start() {
    if (!client || started) return;
    started = true;
    initialUrlError = readOAuthError(deps.location());
    const { data } = client.auth.onAuthStateChange((_event, session) => { if (started) applySession(session); });
    unsubscribeAuth = () => data.subscription.unsubscribe();
    try {
      // Resolves after supabase-js has finished handling a ?code= callback and restored (or refreshed) any stored session.
      const { data: restored, error } = await client.auth.getSession();
      applySession(restored.session);
      if (error && !initialUrlError) initialUrlError = `Could not restore your session: ${error.message}`;
    } catch (cause) {
      applySession(null);
      if (!initialUrlError) initialUrlError = `Could not restore your session: ${cause instanceof Error ? cause.message : "network error"}`;
    }
    if (initialUrlError) {
      deps.storage.removeItem(PENDING_KEY);
      set({ error: initialUrlError });
    }
    const url = deps.location();
    if (readOAuthError(url)) deps.replaceUrl(withoutOAuthError(url));
  }

  async function login() {
    if (!client) { set({ error: "Sign-in is not configured for this build." }); return; }
    if (state.loading || state.signingIn || state.user) return;     // duplicate click / already signed in
    set({ signingIn: true, error: null });
    deps.storage.setItem(PENDING_KEY, "1");
    try {
      const { error } = await client.auth.signInWithOAuth({
        provider: "google",
        // Always let the player choose which Google account to use.
        options: { redirectTo: deps.redirectTo, queryParams: { prompt: "select_account" } },
      });
      if (error) throw new Error(error.message);
      // On success the browser is navigating to Google; stay in "signingIn" until the page unloads.
    } catch (cause) {
      deps.storage.removeItem(PENDING_KEY);
      set({ signingIn: false, error: `Could not start Google sign-in: ${cause instanceof Error ? cause.message : "unknown error"}` });
    }
  }

  async function logout() {
    if (!client) return;
    deps.storage.removeItem(PENDING_KEY);
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) set({ error: `Could not sign out: ${error.message}` });
    applySession(null);
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start,
    login,
    logout,
    startGuest() {
      if (state.user) return;
      try { deps.guestStorage.setItem(GUEST_KEY, "1"); } catch { /* Guest still works for this page if storage is blocked */ }
      set({ guest: true, error: null });
    },
    endGuest() {
      try { deps.guestStorage.removeItem(GUEST_KEY); } catch { /* best effort */ }
      set({ guest: false });
    },
    retryProfile() { if (state.user) { profileUserId = null; void loadProfile(state.user.id); } },
    clearError() { if (state.error) set({ error: null }); },
    /** True once if this tab started a sign-in that has now completed: the player asked to play, so let them in without a second click. */
    takeReturnFromSignIn(): boolean {
      if (!state.user || !state.profile || deps.storage.getItem(PENDING_KEY) !== "1") return false;
      deps.storage.removeItem(PENDING_KEY);
      return true;
    },
    /** Called when the page is restored from the back/forward cache while "signingIn" (the player came back from Google). */
    resetSigningIn() { if (state.signingIn) { deps.storage.removeItem(PENDING_KEY); set({ signingIn: false }); } },
    /** A fresh access token (supabase-js refreshes it if it is about to expire), or null when signed out. */
    async getAccessToken(): Promise<string | null> {
      if (!client || state.guest) return null;
      const { data } = await client.auth.getSession();
      return data.session?.access_token ?? null;
    },
    /** The backend rejected the token and a refresh did not help: end the local session with an explanation. */
    async sessionRejected() {
      await logout();
      set({ error: "Your session has expired. Please sign in again." });
    },
    destroy() { started = false; unsubscribeAuth?.(); unsubscribeAuth = null; listeners.clear(); },
  };
}

export type AuthStore = ReturnType<typeof createAuthStore>;
