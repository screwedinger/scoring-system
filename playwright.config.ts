import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  timeout: 180000,
  expect: { timeout: 16000 },
  workers: 1,
  use: {
    actionTimeout: 16000,
    baseURL: "http://127.0.0.1:4183",
    channel: process.env.CHROME_CHANNEL || "chrome",
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4183 --strictPort",
    url: "http://127.0.0.1:4183",
    reuseExistingServer: false,
  },
});
