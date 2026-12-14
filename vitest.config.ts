import { defineConfig } from 'vitest/config';

/**
 * Per-test time limit, ms. The physics tests simulate seconds of cloth on the CPU (the convergence
 * test runs at up to 1200 substeps/s) and take a few seconds each; CI runners are about three times
 * slower than a laptop. With self-collision and untangling on by default the slowest take about
 * 11 s on an M1 Pro and 33 s on CI, so 30 s was too tight there.
 */
const TEST_TIMEOUT = 120_000;

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts', 'learn/.vitepress/**/*.test.ts'],
    testTimeout: TEST_TIMEOUT,
  },
});
