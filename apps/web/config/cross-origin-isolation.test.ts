import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { CROSS_ORIGIN_ISOLATION_HEADERS, crossOriginIsolationMiddleware } from "./cross-origin-isolation.ts";

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const server: Server = createServer((request, response) => {
    crossOriginIsolationMiddleware(request, response, () => {
      response.statusCode = request.url === "/missing" ? 404 : 200;
      response.end("x");
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

describe("cross-origin isolation headers", () => {
  it("are sent on HTML, assets, worker scripts and 404 responses alike", async () => {
    await withServer(async base => {
      for (const path of ["/", "/assets/python-runtime.worker-abc.js", "/missing"]) {
        const response = await fetch(base + path);
        assert.equal(response.headers.get("cross-origin-opener-policy"), "same-origin", path);
        assert.equal(response.headers.get("cross-origin-embedder-policy"), "require-corp", path);
      }
    });
  });

  it("match the values the runtime diagnostics require", () => {
    assert.deepEqual(CROSS_ORIGIN_ISOLATION_HEADERS, {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    });
  });

  it("are configured in vite.config.ts for dev and preview", () => {
    const config = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
    assert.match(config, /configureServer\(server\)[^]*crossOriginIsolationMiddleware/);
    assert.match(config, /configurePreviewServer\(server\)[^]*crossOriginIsolationMiddleware/);
    assert.match(config, /server: \{[^}]*headers: \{ \.\.\.CROSS_ORIGIN_ISOLATION_HEADERS \}/);
    assert.match(config, /preview: \{[^}]*headers: \{ \.\.\.CROSS_ORIGIN_ISOLATION_HEADERS \}/);
  });

  it("are declared for every path in public/_headers (Netlify / Cloudflare Pages)", () => {
    const file = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
    const [path, ...rules] = file.trim().split(/\r?\n/);
    assert.equal(path.trim(), "/*");
    const headers = Object.fromEntries(rules.map(line => line.trim().split(/:\s*/) as [string, string]));
    assert.deepEqual(headers, CROSS_ORIGIN_ISOLATION_HEADERS);
  });
});
