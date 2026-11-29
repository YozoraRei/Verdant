import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const crossOriginIsolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    headers: crossOriginIsolationHeaders,
  },
  preview: {
    host: "127.0.0.1",
    headers: crossOriginIsolationHeaders,
  },
});
