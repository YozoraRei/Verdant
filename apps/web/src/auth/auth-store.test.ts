import assert from "node:assert/strict";
import test from "node:test";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { createAuthStore, type AuthClientLike, type Profile } from "./auth-store.ts";

const tick = () => new Promise(resolve => setTimeout(resolve, 5));

function fakeSession(id = "user-1"): Session {
  return { access_token: `token-${id}`, refresh_token: "r", expires_in: 3600, expires_at: 9999999999, token_type: "bearer",
    user: { id, email: `${id}@example.com`, app_metadata: {}, user_metadata: {}, aud: "authenticated", created_at: "" } } as Session;
}
const profileFor = (id: string): Profile => ({ id, display_name: "Alice", email: `${id}@example.com`, avatar_url: null, created_at: "", updated_at: "" });

function setup(options: { session?: Session | null; url?: string; getSessionError?: string; rpcError?: string; oauthError?: string } = {}) {
  const calls = { oauth: [] as unknown[], signOut: 0, rpc: 0, listeners: 0, unsubscribed: 0, replaced: [] as string[] };
  let emit: (event: AuthChangeEvent, session: Session | null) => void = () => {};
  let session = options.session ?? null;
  let rpcFails = options.rpcError;
  const client: AuthClientLike = {
    auth: {
      getSession: async () => ({ data: { session }, error: options.getSessionError ? { message: options.getSessionError } : null }),
      onAuthStateChange(callback) { calls.listeners++; emit = callback; return { data: { subscription: { unsubscribe() { calls.unsubscribed++; } } } }; },
      signInWithOAuth: async args => { calls.oauth.push(args); return { data: {}, error: options.oauthError ? { message: options.oauthError } : null }; },
      signOut: async () => { calls.signOut++; session = null; return { error: null }; },
    },
    rpc: async () => {
      calls.rpc++;
      if (rpcFails) return { data: null, error: { message: rpcFails } };
      return { data: profileFor(session?.user.id ?? "none"), error: null };
    },
  };
  const memory = new Map<string, string>();
  const guestMemory = new Map<string, string>();
  let url = options.url ?? "https://verdant.example/";
  const store = createAuthStore({
    client, redirectTo: "https://verdant.example/",
    storage: { getItem: k => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: k => void memory.delete(k) },
    guestStorage: { getItem: k => guestMemory.get(k) ?? null, setItem: (k, v) => void guestMemory.set(k, v), removeItem: k => void guestMemory.delete(k) },
    location: () => new URL(url),
    replaceUrl: next => { calls.replaced.push(next); url = new URL(next, url).href; },
  });
  return { store, calls, memory, guestMemory, emit: (e: AuthChangeEvent, s: Session | null) => { session = s; emit(e, s); }, fixRpc: () => { rpcFails = undefined; } };
}

test("without Supabase configuration nothing is simulated", async () => {
  const store = createAuthStore({ client: null, redirectTo: "", storage: new Map() as never, guestStorage: new Map() as never, location: () => new URL("https://x/"), replaceUrl: () => {} });
  await store.start();
  assert.deepEqual([store.getState().configured, store.getState().loading, store.getState().user], [false, false, null]);
  await store.login();
  assert.match(store.getState().error ?? "", /not configured/i);
});

test("signed-out visitor: restore finishes, loading ends, no error", async () => {
  const { store } = setup();
  assert.equal(store.getState().loading, true);
  await store.start();
  assert.deepEqual([store.getState().loading, store.getState().user, store.getState().error], [false, null, null]);
});

test("stored session is restored and the profile is loaded exactly once despite repeated auth events", async () => {
  const { store, calls, emit } = setup({ session: fakeSession() });
  await store.start();
  assert.equal(store.getState().loading, true, "still loading until the profile is in");
  await tick();
  assert.equal(store.getState().loading, false);
  assert.equal(store.getState().profile?.display_name, "Alice");
  assert.equal(store.getState().user?.id, "user-1");
  emit("SIGNED_IN", fakeSession());          // supabase-js re-emits SIGNED_IN on tab focus
  emit("TOKEN_REFRESHED", fakeSession());
  await tick();
  assert.equal(calls.rpc, 1, "ensure_my_profile must not be called again for the same user");
});

test("only one Supabase listener, even if start() is called twice; destroy unsubscribes", async () => {
  const { store, calls } = setup();
  await Promise.all([store.start(), store.start()]);
  assert.equal(calls.listeners, 1);
  store.destroy();
  assert.equal(calls.unsubscribed, 1);
});

test("login requests Google OAuth with the redirect URL, and duplicate clicks are ignored", async () => {
  const { store, calls, memory } = setup();
  await store.start();
  await Promise.all([store.login(), store.login(), store.login()]);
  assert.equal(calls.oauth.length, 1);
  const args = calls.oauth[0] as { provider: string; options: { redirectTo: string } };
  assert.equal(args.provider, "google");
  assert.equal(args.options.redirectTo, "https://verdant.example/");
  assert.equal(store.getState().signingIn, true);
  assert.equal(memory.get("verdant:oauth-pending"), "1");
  store.resetSigningIn();                    // back/forward-cache return from Google
  assert.equal(store.getState().signingIn, false);
});

test("login ignored while the session is still being restored or already signed in", async () => {
  const a = setup(); a.store.login(); await tick();
  assert.equal(a.calls.oauth.length, 0, "loading");
  const b = setup({ session: fakeSession() }); await b.store.start(); await tick(); await b.store.login();
  assert.equal(b.calls.oauth.length, 0, "already signed in");
});

test("OAuth start failure shows a message and re-enables sign-in", async () => {
  const { store, memory } = setup({ oauthError: "provider is not enabled" });
  await store.start();
  await store.login();
  assert.match(store.getState().error ?? "", /provider is not enabled/);
  assert.equal(store.getState().signingIn, false);
  assert.equal(memory.has("verdant:oauth-pending"), false);
});

test("cancelled sign-in on return: friendly error, URL cleaned, still signed out", async () => {
  const { store, calls, memory } = setup({ url: "https://verdant.example/?error=access_denied&error_code=access_denied&error_description=denied" });
  memory.set("verdant:oauth-pending", "1");
  await store.start();
  assert.match(store.getState().error ?? "", /cancelled/i);
  assert.deepEqual(calls.replaced, ["/"]);
  assert.equal(store.getState().user, null);
  assert.equal(memory.has("verdant:oauth-pending"), false);
});

test("session restore failure is reported", async () => {
  const { store } = setup({ getSessionError: "network down" });
  await store.start();
  assert.match(store.getState().error ?? "", /network down/);
  assert.equal(store.getState().loading, false);
});

test("returning from Google lets the player in automatically, once", async () => {
  const { store, memory } = setup({ session: fakeSession() });
  memory.set("verdant:oauth-pending", "1");
  await store.start(); await tick();
  assert.equal(store.takeReturnFromSignIn(), true);
  assert.equal(store.takeReturnFromSignIn(), false);
});

test("a plain reload with a stored session does not auto-enter", async () => {
  const { store } = setup({ session: fakeSession() });
  await store.start(); await tick();
  assert.equal(store.takeReturnFromSignIn(), false);
});

test("profile failure keeps the user signed in with an error; retry recovers", async () => {
  const { store, calls, fixRpc } = setup({ session: fakeSession(), rpcError: "relation public.profiles does not exist" });
  await store.start(); await tick();
  assert.equal(store.getState().profile, null);
  assert.match(store.getState().error ?? "", /profile/i);
  assert.equal(store.getState().user?.id, "user-1");
  assert.equal(store.getState().loading, false);
  fixRpc(); store.retryProfile(); await tick();
  assert.equal(store.getState().profile?.id, "user-1");
  assert.equal(store.getState().error, null);
  assert.equal(calls.rpc, 2);
});

test("logout clears user, session and profile; sign-out event from supabase does too", async () => {
  const { store, calls, emit } = setup({ session: fakeSession() });
  await store.start(); await tick();
  await store.logout();
  assert.equal(calls.signOut, 1);
  assert.deepEqual([store.getState().user, store.getState().session, store.getState().profile], [null, null, null]);
  emit("SIGNED_IN", fakeSession("user-2")); await tick();
  assert.equal(store.getState().profile?.id, "user-2");
  emit("SIGNED_OUT", null);                  // e.g. refresh token rejected: expired session
  assert.deepEqual([store.getState().user, store.getState().profile], [null, null]);
});

test("a profile response that arrives after sign-out is discarded", async () => {
  const { store, emit } = setup({ session: fakeSession() });
  await store.start();
  emit("SIGNED_OUT", null);                  // before the deferred profile load runs
  await tick();
  assert.equal(store.getState().profile, null);
  assert.equal(store.getState().user, null);
});

test("subscribers are notified and snapshots are stable between changes", async () => {
  const { store } = setup();
  let notifications = 0;
  store.subscribe(() => notifications++);
  const before = store.getState();
  assert.equal(store.getState(), before);
  await store.start();
  assert.ok(notifications >= 1);
  assert.notEqual(store.getState(), before);
});

test("getAccessToken returns the current token, or null when signed out", async () => {
  const { store, emit } = setup({ session: fakeSession() });
  await store.start();
  assert.equal(await store.getAccessToken(), "token-user-1");
  emit("SIGNED_OUT", null);
  assert.equal(await store.getAccessToken(), null);
});


test("Guest mode persists locally without creating a Supabase session or profile", async () => {
  const { store, guestMemory, calls } = setup();
  await store.start();
  store.startGuest();
  assert.equal(store.getState().guest, true);
  assert.equal(guestMemory.get("verdant:guest-mode"), "1");
  assert.equal(await store.getAccessToken(), null);
  assert.equal(calls.rpc, 0);
  store.endGuest();
  assert.equal(store.getState().guest, false);
  assert.equal(guestMemory.has("verdant:guest-mode"), false);
});

test("an authenticated account clears a previously stored Guest marker", async () => {
  const { store, guestMemory, emit } = setup();
  guestMemory.set("verdant:guest-mode", "1");
  await store.start();
  assert.equal(store.getState().guest, true);
  emit("SIGNED_IN", fakeSession());
  await tick();
  assert.equal(store.getState().guest, false);
  assert.equal(guestMemory.has("verdant:guest-mode"), false);
});
