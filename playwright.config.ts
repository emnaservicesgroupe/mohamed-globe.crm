import { defineConfig } from "@playwright/test";
// Uses the Chrome that is already on this Mac. Start the practice copy first:  npm run local:practice
export default defineConfig({
  testDir: "tests/e2e", workers: 1, timeout: 90_000, reporter: "list", outputDir: "test-results/run", preserveOutput: "never",
  use: { baseURL: "http://localhost:3201", channel: "chrome", headless: true, viewport: { width: 1360, height: 850 }, actionTimeout: 15_000, navigationTimeout: 30_000 },
});
