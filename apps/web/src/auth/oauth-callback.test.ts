import assert from "node:assert/strict";
import test from "node:test";
import { readOAuthError, withoutOAuthError } from "./oauth-callback.ts";

test("no error in a normal or ?code= callback URL", () => {
  assert.equal(readOAuthError(new URL("https://verdant.example/")), null);
  assert.equal(readOAuthError(new URL("https://verdant.example/?code=abc123")), null);
});

test("cancelled sign-in (access_denied) in the query string", () => {
  const message = readOAuthError(new URL("https://verdant.example/?error=access_denied&error_code=access_denied&error_description=User+denied"));
  assert.match(message ?? "", /cancelled/i);
});

test("other provider errors surface the description, also from the hash", () => {
  const message = readOAuthError(new URL("https://verdant.example/#error=server_error&error_description=Unable+to+exchange+external+code"));
  assert.equal(message, "Google sign-in failed: Unable to exchange external code");
});

test("error without description still gives a message", () => {
  assert.equal(readOAuthError(new URL("https://verdant.example/?error=server_error")), "Google sign-in failed. Please try again.");
});

test("withoutOAuthError removes only the error parameters", () => {
  const url = new URL("https://verdant.example/play?lang=en&error=access_denied&error_code=x&error_description=y#section");
  assert.equal(withoutOAuthError(url), "/play?lang=en#section");
  assert.equal(withoutOAuthError(new URL("https://verdant.example/#error=a&error_description=b")), "/");
});
