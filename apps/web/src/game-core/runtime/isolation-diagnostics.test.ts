import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  diagnoseIsolation, formatIsolationError, probeDocumentHeaders, readIsolationEnvironment, type IsolationEnvironment,
} from "./isolation-diagnostics.ts";

const broken: IsolationEnvironment = {
  crossOriginIsolated: false, sharedArrayBuffer: false, secureContext: true, protocol: "http:", hostname: "127.0.0.1",
  topLevel: true, mode: "development", headers: { coop: null, coep: null },
};

describe("diagnoseIsolation", () => {
  it("passes when the page is isolated and SharedArrayBuffer exists", () => {
    const report = diagnoseIsolation({ ...broken, crossOriginIsolated: true, sharedArrayBuffer: true });
    assert.equal(report.ok, true);
  });

  it("names both missing headers and mentions the dev server", () => {
    const report = diagnoseIsolation(broken);
    assert.equal(report.cause, "missing-both");
    assert.match(report.message, /Cross-Origin-Opener-Policy.*missing/);
    assert.match(report.message, /Cross-Origin-Embedder-Policy.*missing/);
    assert.match(report.message, /Vite dev server/);
    assert.ok(report.advice.some(line => line.includes("same-origin") && line.includes("require-corp")));
  });

  it("distinguishes a missing COOP from a missing COEP and from wrong values", () => {
    assert.equal(diagnoseIsolation({ ...broken, headers: { coop: null, coep: "require-corp" } }).cause, "missing-coop");
    assert.equal(diagnoseIsolation({ ...broken, headers: { coop: "same-origin", coep: null } }).cause, "missing-coep");
    const wrong = diagnoseIsolation({ ...broken, headers: { coop: "same-origin-allow-popups", coep: "credentialless" } });
    assert.equal(wrong.cause, "missing-both");
    assert.match(wrong.message, /"same-origin-allow-popups"/);
  });

  it("explains insecure contexts (LAN IP) before blaming headers", () => {
    const report = diagnoseIsolation({ ...broken, secureContext: false, hostname: "192.168.1.20", headers: { coop: "same-origin", coep: "require-corp" } });
    assert.equal(report.cause, "insecure-context");
    assert.match(report.message, /192\.168\.1\.20/);
  });

  it("explains iframes", () => {
    assert.equal(diagnoseIsolation({ ...broken, topLevel: false }).cause, "embedded-frame");
  });

  it("handles unreadable headers and the 'headers present but still not isolated' case", () => {
    assert.equal(diagnoseIsolation({ ...broken, headers: null }).cause, "headers-unreadable");
    assert.equal(diagnoseIsolation({ ...broken, headers: { coop: "same-origin", coep: "require-corp" } }).cause, "headers-ok-but-not-isolated");
  });

  it("production wording points at the host, and the formatted error lists advice as bullets", () => {
    const report = diagnoseIsolation({ ...broken, mode: "production" });
    assert.match(report.message, /production host/);
    assert.match(formatIsolationError(report), /\n• /);
    assert.ok(report.advice.some(line => line.includes("docs/PYTHON_RUNTIME.md")));
  });
});

describe("probeDocumentHeaders / readIsolationEnvironment", () => {
  it("reads COOP and COEP from a HEAD response", async () => {
    const calls: string[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${url}`);
      return new Response(null, { headers: { "Cross-Origin-Opener-Policy": "same-origin" } });
    }) as unknown as typeof fetch;
    assert.deepEqual(await probeDocumentHeaders(fakeFetch, "http://127.0.0.1:5173/"), { coop: "same-origin", coep: null });
    assert.deepEqual(calls, ["HEAD http://127.0.0.1:5173/"]);
  });

  it("returns null instead of throwing when the request fails", async () => {
    const failing = (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch;
    assert.equal(await probeDocumentHeaders(failing, "http://x/"), null);
  });

  it("derives the environment from a global-like scope", () => {
    const scope = { crossOriginIsolated: true, SharedArrayBuffer, isSecureContext: true, location: { protocol: "https:", hostname: "verdant.example", href: "https://verdant.example/" } };
    assert.deepEqual(readIsolationEnvironment(scope, "production"), {
      crossOriginIsolated: true, sharedArrayBuffer: true, secureContext: true, protocol: "https:", hostname: "verdant.example", topLevel: true, mode: "production",
    });
    const frame = { ...scope, top: {}, self: {} };
    assert.equal(readIsolationEnvironment(frame).topLevel, false);
  });
});
