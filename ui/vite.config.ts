import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Where /v1 goes. The fake server by default, or the real one:
//   ATLAS_URL=https://abhi-home.<your-tailnet>.ts.net npm run dev
//
// There is deliberately no token here, and no VITE_ variable for one: Vite copies VITE_ values
// into the built page, where anyone who opens it can read them. You type the token into the page.
const proxy = {
  "/v1": { target: process.env.ATLAS_URL ?? "http://127.0.0.1:8099", changeOrigin: true },
};

// The same policy the real server sends (atlas/api/static_ui.py), so tests catch violations.
const csp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy },
  preview: { host: "127.0.0.1", proxy, headers: { "Content-Security-Policy": csp } },
  build: { target: "es2022", sourcemap: false },
  test: { include: ["tests/unit/**/*.test.ts"], environment: "node" },
});
