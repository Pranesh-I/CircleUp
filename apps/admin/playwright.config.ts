import { defineConfig, devices } from "@playwright/test";

// Not the ports of the member app's tests, so that both can run at the same time.
const port = 3210;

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
    command: "node tests/fakes/serve.ts start", url: `http://localhost:${port}`,
    env: { PORT: String(port), FAKE_OIDC_PORT: "4211", FAKE_GATEWAY_PORT: "4111", FAKE_STORAGE_PORT: "4311" }, reuseExistingServer: false, timeout: 30_000,
  },
});
