import { defineConfig, devices } from "@playwright/test";
import { ports } from "./ports.ts";

const MOCK_PORT = ports.mock;
const UI_PORT = ports.page;

// The tests use the built page, with the real security policy, against the fake Atlas server.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Six windows test at the same time on one laptop.
  workers: process.env.CI ? undefined : 3,
  retries: 0,
  timeout: 20_000,
  expect: { timeout: 7_000 },
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${UI_PORT}`, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
    // Closest thing to your iPhone:  npx playwright install webkit && WEBKIT=1 npm run e2e
    ...(process.env.WEBKIT ? [{ name: "iphone", use: { ...devices["iPhone 15"] } }] : []),
  ],
  webServer: [
    {
      command: `python3 ../mock/atlas_mock.py --quiet --port ${MOCK_PORT}`,
      url: `http://127.0.0.1:${MOCK_PORT}/v1/health`,
      reuseExistingServer: false,
    },
    {
      command: `npm run build && npx vite preview --strictPort --port ${UI_PORT}`,
      url: `http://127.0.0.1:${UI_PORT}`,
      env: { ATLAS_URL: `http://127.0.0.1:${MOCK_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
