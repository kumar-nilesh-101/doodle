import { defineConfig } from '@playwright/test';

const PORT = 8790;
const RUNNER_PORT = 8791;
const RUNNER_TOKEN = 'e2e-runner-token';
export const E2E_DB = process.env.DATABASE_URL_E2E ?? 'postgres://localhost:5432/doodle_e2e';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 1,
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  webServer: [
    {
      // The code runner, with the local toolchains (or point RUNNER_URL at a container).
      command: 'node apps/runner/src/server.ts',
      url: `http://127.0.0.1:${RUNNER_PORT}/health`,
      reuseExistingServer: false,
      env: { PORT: String(RUNNER_PORT), RUNNER_TOKEN },
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: 'node e2e/reset-db.ts && node apps/api/src/server.ts',
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      env: {
        PORT: String(PORT),
        DATABASE_URL: E2E_DB,
        RUNNER_URL: process.env.RUNNER_URL ?? `http://127.0.0.1:${RUNNER_PORT}`,
        RUNNER_TOKEN,
        AUTH_MODE: 'none',
      },
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
