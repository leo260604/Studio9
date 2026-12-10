import { defineConfig } from "vitest/config";

const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgresql://studio9:studio9@localhost:5432/studio9_test";

export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["./tests/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: TEST_DB,
      JOBS_ENABLED: "false",
      MAIL_ENABLED: "false",
      APP_URL: "http://localhost:5173",
      CORS_ORIGINS: "http://localhost:5173",
      SEED_DEMO_DATA: "true",
    },
  },
});
