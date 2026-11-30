import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_PYODIDE_BASE_URL, PYODIDE_VERSION, describePyodideLoadFailure, resolvePyodideBaseUrl } from "./pyodide-config.ts";

describe("Pyodide location", () => {
  it("defaults to the pinned jsDelivr distribution", () => {
    assert.equal(DEFAULT_PYODIDE_BASE_URL, `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`);
    assert.equal(resolvePyodideBaseUrl(undefined, "http://127.0.0.1:5173"), DEFAULT_PYODIDE_BASE_URL);
    assert.equal(resolvePyodideBaseUrl("  ", "http://127.0.0.1:5173"), DEFAULT_PYODIDE_BASE_URL);
  });

  it("resolves a self-hosted path against the page origin and normalizes the trailing slash", () => {
    assert.equal(resolvePyodideBaseUrl("/pyodide", "https://verdant.example"), "https://verdant.example/pyodide/");
    assert.equal(resolvePyodideBaseUrl("/pyodide/", "https://verdant.example"), "https://verdant.example/pyodide/");
    assert.equal(resolvePyodideBaseUrl("https://static.example/py/", "https://verdant.example"), "https://static.example/py/");
  });

  it("explains CORS/CORP for cross-origin loads and file placement for same-origin loads", () => {
    const cross = describePyodideLoadFailure(DEFAULT_PYODIDE_BASE_URL, new TypeError("Failed to fetch"), "http://127.0.0.1:5173");
    assert.match(cross, /Failed to fetch/);
    assert.match(cross, /Cross-Origin-Resource-Policy/);
    assert.match(cross, /VITE_PYODIDE_BASE_URL/);
    const same = describePyodideLoadFailure("http://127.0.0.1:5173/pyodide/", new Error("404"), "http://127.0.0.1:5173");
    assert.match(same, /pyodide\.asm\.wasm/);
    assert.doesNotMatch(same, /Cross-Origin-Resource-Policy/);
  });
});
