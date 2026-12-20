import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/api/test/**/*.test.ts', 'apps/runner/test/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/fixtures/**', 'content/**'],
    testTimeout: 60_000,
    fileParallelism: false,
  },
});
