import type { AuthState } from "./auth-store.ts";

export type EntryAction = "retry-load" | "login" | "retry-profile" | "enter" | "none";

export interface EntryButton { label: string; disabled: boolean; action: EntryAction }

/**
 * What the existing login button shows and does. Order matters: a runtime load failure keeps its RETRY,
 * then the auth states are walked from "cannot sign in" to "ready to enter".
 */
export function entryButton(input: { loadFailed: boolean; loginRequested: boolean; auth: Pick<AuthState, "configured" | "loading" | "signingIn" | "user" | "profile" | "guest"> }): EntryButton {
  const { loadFailed, loginRequested, auth } = input;
  if (loadFailed) return { label: "RETRY", disabled: false, action: "retry-load" };
  if (!auth.configured) return { label: "SIGN-IN UNAVAILABLE", disabled: true, action: "none" };
  if (auth.loading) return { label: "CHECKING SESSION...", disabled: true, action: "none" };
  if (auth.signingIn) return { label: "REDIRECTING...", disabled: true, action: "none" };
  if (auth.guest) {
    if (loginRequested) return { label: "WAITING...", disabled: true, action: "none" };
    return { label: "ENTER AS GUEST", disabled: false, action: "enter" };
  }
  if (!auth.user) return { label: "CONTINUE WITH GOOGLE", disabled: false, action: "login" };
  if (!auth.profile) return { label: "RETRY", disabled: false, action: "retry-profile" };
  if (loginRequested) return { label: "WAITING...", disabled: true, action: "none" };
  return { label: "ENTER GAME", disabled: false, action: "enter" };
}
