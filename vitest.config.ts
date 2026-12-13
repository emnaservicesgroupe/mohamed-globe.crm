import path from "node:path";
import { defineConfig } from "vitest/config";

const root = import.meta.dirname;
export default defineConfig({
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    include: ["tests/**/*.test.ts"], globalSetup: "tests/setup-db.ts", setupFiles: "tests/own-db.ts", fileParallelism: false, testTimeout: 30_000, hookTimeout: 60_000,
    env: { DATABASE_URL: "postgres://globebridge:local-only@127.0.0.1:5599/gb_test", APP_SECRET: "test-only-secret-test-only-secret-1234", FILES_DIR: path.join(root, ".testdb-files"), EMAIL_MODE: "capture" },
  },
});
