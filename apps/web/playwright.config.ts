import { defineConfig, devices } from "@playwright/test";

const port = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: 4,
  timeout: 20_000,
  expect: { timeout: 7_000 },
  reporter: "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // The production build against the fakes. Run `npm run build` first.
  webServer: {
    command: "node tests/fakes/serve.ts start",
    url: `http://localhost:${port}`,
    env: { PORT: String(port), FAKE_OIDC_PORT: "4201" },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
