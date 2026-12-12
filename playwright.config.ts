import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3048);

export default defineConfig({
  testDir: "e2e",
  timeout: 360_000,
  outputDir: ".kit/e2e-results",
  use: {
    baseURL: process.env.E2E_URL ?? `http://localhost:${port}`,
    video: "on",
    viewport: { width: 1280, height: 800 },
  },
  // Reuse a running dev server (the BoxLite box stays warm between runs); start one otherwise.
  webServer: process.env.E2E_URL
    ? undefined
    : { command: `npx next dev -p ${port}`, port, reuseExistingServer: true, timeout: 120_000 },
});
