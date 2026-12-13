import { defineConfig } from 'vitest/config';

/**
 * Per-test time limit, ms. The physics tests simulate seconds of cloth on the CPU (the convergence
 * test runs at up to 1200 substeps/s) and take a few seconds each; CI runners are slower than a
 * laptop, and the default 5 s was too tight there.
 */
const TEST_TIMEOUT = 30_000;

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts', 'learn/.vitepress/**/*.test.ts'],
    testTimeout: TEST_TIMEOUT,
  },
});
