import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { CROSS_ORIGIN_ISOLATION_HEADERS, crossOriginIsolationMiddleware } from "./config/cross-origin-isolation.ts";

/**
 * Adds COOP/COEP to every dev and preview response through a first-in-line middleware, so the
 * headers cannot be skipped by a fallback, 404, or worker-script response. `server.headers` /
 * `preview.headers` below cover Vite's static file handlers as well.
 * Production builds are static files: the host must send the same headers (docs/PYTHON_RUNTIME.md).
 */
function crossOriginIsolation(): Plugin {
  return {
    name: "verdant-cross-origin-isolation",
    configureServer(server) { server.middlewares.use(crossOriginIsolationMiddleware); },
    configurePreviewServer(server) { server.middlewares.use(crossOriginIsolationMiddleware); },
  };
}

export default defineConfig({
  plugins: [react(), crossOriginIsolation()],
  // Bind to all interfaces for LAN testing. Do not expose the Vite dev server to the Internet.
  server: { host: "0.0.0.0", headers: { ...CROSS_ORIGIN_ISOLATION_HEADERS } },
  preview: { host: "0.0.0.0", headers: { ...CROSS_ORIGIN_ISOLATION_HEADERS } },
});
