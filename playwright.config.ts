import { defineConfig, devices } from "@playwright/test";

const externalOrigin = process.env.PDF_WATERMARK_E2E_ORIGIN;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL: externalOrigin ?? "http://localhost:4377",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: externalOrigin ? undefined : {
    command: "npm run preview -- --port 4377 --ignore-lock",
    url: "http://localhost:4377",
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 120_000,
  },
});
