import { defineConfig, devices } from "@playwright/test";

const SERVER_PORT = "3100";
const CLIENT_PORT = "5180";

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${CLIENT_PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "pnpm --filter @hradby/server e2e:server",
      url: `http://localhost:${SERVER_PORT}/api/health`,
      env: { SERVER_PORT, NODE_ENV: "test" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // --bypass-lock: e2e may run next to a developer's own dev server; they use different ports.
      command: "pnpm --filter @hradby/client exec vite --bypass-lock",
      url: `http://localhost:${CLIENT_PORT}`,
      env: { SERVER_PORT, CLIENT_PORT },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
