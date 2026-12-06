import { defineConfig } from 'vitest/config';

// E2E de humo (Chromium real via playwright). Se ejecuta con `npm run e2e` (construye antes).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/e2e/**/*.spec.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
