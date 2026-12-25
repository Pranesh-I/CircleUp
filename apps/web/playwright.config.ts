import { defineConfig, devices } from "@playwright/test";

const port = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: 2,
  // Long, because antivirus software can freeze every process for 10 seconds. No retries: they
  // would hide a test that really is unreliable.
  timeout: 90_000,
  expect: { timeout: 25_000 },
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // The production build against the fakes. Run `npm run build` first.
  webServer: {
    command: "node tests/fakes/serve.ts start",
    url: `http://localhost:${port}`,
    env: { PORT: String(port), FAKE_OIDC_PORT: "4201", FAKE_GATEWAY_PORT: "4101", FAKE_STORAGE_PORT: "4301", FAKE_MAP_PORT: "4401" },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
