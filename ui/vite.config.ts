import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { ports } from "./ports.ts";

// Where /v1 goes. The fake server by default, or the real one:
//   ATLAS_URL=https://abhi-home.<your-tailnet>.ts.net npm run dev
//
// There is deliberately no token here, and no VITE_ variable for one: Vite copies VITE_ values
// into the built page, where anyone who opens it can read them. You type the token into the page.
const proxy = {
  "/v1": { target: process.env.ATLAS_URL ?? `http://127.0.0.1:${ports.fake}`, changeOrigin: true },
};

// The same policy the real server sends (atlas/api/static_ui.py), so tests catch violations.
// 'wasm-unsafe-eval' lets the hand tracker run its WebAssembly. It does not allow eval().
const csp =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: ports.dev, strictPort: true, proxy },
  preview: { host: "127.0.0.1", proxy, headers: { "Content-Security-Policy": csp } },
  // No data: addresses for fonts and workers: the policy above would block them.
  build: { target: "es2022", sourcemap: false, assetsInlineLimit: 0, chunkSizeWarningLimit: 1200 },
  worker: { format: "es" },
  test: { include: ["tests/unit/**/*.test.ts"], environment: "node" },
});
