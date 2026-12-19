import assert from "node:assert/strict";
import test from "node:test";
import { entryButton } from "./entry-button.ts";

const base = {
  configured: false,
  loading: false,
  signingIn: false,
  user: null,
  profile: null,
  guest: true,
};

test("a persisted Guest visitor can enter even when Supabase is not configured", () => {
  assert.deepEqual(
    entryButton({ loadFailed: false, loginRequested: false, auth: base }),
    { label: "ENTER AS GUEST", disabled: false, action: "enter" },
  );
});

test("Guest entry waits while the stored Supabase session is being checked", () => {
  assert.equal(
    entryButton({ loadFailed: false, loginRequested: false, auth: { ...base, loading: true } }).disabled,
    true,
  );
});

test("runtime failure keeps the retry action ahead of Guest entry", () => {
  assert.deepEqual(
    entryButton({ loadFailed: true, loginRequested: false, auth: base }),
    { label: "RETRY", disabled: false, action: "retry-load" },
  );
});
