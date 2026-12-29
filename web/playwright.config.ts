import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4179";
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.pw.ts",
  use: {
    baseURL,
    viewport: { width: 860, height: 540 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "pnpm exec vite preview --host 127.0.0.1 --port 4179 --strictPort",
    url: baseURL,
  },
});
