import assert from "node:assert/strict";
import test from "node:test";
import { entryButton } from "./entry-button.ts";

const base = {
  configured: true,
  loading: false,
  signingIn: false,
  user: null,
  profile: null,
  guest: true,
};

test("a persisted Guest visitor still has the Google sign-in action", () => {
  assert.deepEqual(
    entryButton({ loadFailed: false, loginRequested: false, auth: base }),
    { label: "CONTINUE WITH GOOGLE", disabled: false, action: "login" },
  );
});

test("a persisted Guest visitor waits after choosing local Guest play", () => {
  assert.deepEqual(
    entryButton({ loadFailed: false, loginRequested: true, auth: base }),
    { label: "WAITING...", disabled: true, action: "none" },
  );
});

test("sign-in remains unavailable without Supabase configuration", () => {
  assert.deepEqual(
    entryButton({ loadFailed: false, loginRequested: false, auth: { ...base, configured: false } }),
    { label: "SIGN-IN UNAVAILABLE", disabled: true, action: "none" },
  );
});

test("session restoration disables entry actions until the stored session is checked", () => {
  assert.equal(
    entryButton({ loadFailed: false, loginRequested: false, auth: { ...base, loading: true } }).disabled,
    true,
  );
});

test("runtime failure keeps the retry action", () => {
  assert.deepEqual(
    entryButton({ loadFailed: true, loginRequested: false, auth: base }),
    { label: "RETRY", disabled: false, action: "retry-load" },
  );
});

test("a signed-in account can enter the game", () => {
  assert.deepEqual(
    entryButton({ loadFailed: false, loginRequested: false, auth: { ...base, guest: false, user: {} as never, profile: {} as never } }),
    { label: "ENTER GAME", disabled: false, action: "enter" },
  );
});
