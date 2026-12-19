import assert from "node:assert/strict";
import test from "node:test";
import { entryButton } from "./entry-button.ts";

const user = { id: "u" } as never;
const profile = { id: "u" } as never;
const base = { configured: true, loading: false, signingIn: false, user: null, profile: null };
const pick = (auth: object, extra: { loadFailed?: boolean; loginRequested?: boolean } = {}) =>
  entryButton({ loadFailed: false, loginRequested: false, auth: { ...base, ...auth }, ...extra });

test("button follows the authentication state", () => {
  assert.deepEqual(pick({ configured: false }), { label: "SIGN-IN UNAVAILABLE", disabled: true, action: "none" });
  assert.deepEqual(pick({ loading: true }), { label: "CHECKING SESSION...", disabled: true, action: "none" });
  assert.deepEqual(pick({ signingIn: true }), { label: "REDIRECTING...", disabled: true, action: "none" });
  assert.deepEqual(pick({}), { label: "CONTINUE WITH GOOGLE", disabled: false, action: "login" });
  assert.deepEqual(pick({ user }), { label: "RETRY", disabled: false, action: "retry-profile" });
  assert.deepEqual(pick({ user, profile }), { label: "ENTER GAME", disabled: false, action: "enter" });
  assert.deepEqual(pick({ user, profile }, { loginRequested: true }), { label: "WAITING...", disabled: true, action: "none" });
});

test("a Python/scene failure keeps its RETRY whatever the auth state", () => {
  assert.equal(pick({ user, profile }, { loadFailed: true }).action, "retry-load");
  assert.equal(pick({}, { loadFailed: true }).action, "retry-load");
});
