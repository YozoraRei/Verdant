import type { AuthState } from "./auth-store.ts";

export type EntryAction = "retry-load" | "login" | "retry-profile" | "enter" | "none";

export interface EntryButton { label: string; disabled: boolean; action: EntryAction }

/**
 * The primary action is account sign-in whenever no account is active. Guest play is a
 * separate secondary action, so a persisted Guest session never hides the login option.
 */
export function entryButton(input: { loadFailed: boolean; loginRequested: boolean; auth: Pick<AuthState, "configured" | "loading" | "signingIn" | "user" | "profile" | "guest"> }): EntryButton {
  const { loadFailed, loginRequested, auth } = input;
  if (loadFailed) return { label: "RETRY", disabled: false, action: "retry-load" };
  if (auth.loading) return { label: "CHECKING SESSION...", disabled: true, action: "none" };
  if (auth.signingIn) return { label: "REDIRECTING...", disabled: true, action: "none" };
  if (auth.guest && loginRequested) return { label: "WAITING...", disabled: true, action: "none" };
  if (!auth.configured) return { label: "SIGN-IN UNAVAILABLE", disabled: true, action: "none" };
  if (!auth.user) return { label: "CONTINUE WITH GOOGLE", disabled: false, action: "login" };
  if (!auth.profile) return { label: "RETRY", disabled: false, action: "retry-profile" };
  if (loginRequested) return { label: "WAITING...", disabled: true, action: "none" };
  return { label: "ENTER GAME", disabled: false, action: "enter" };
}
