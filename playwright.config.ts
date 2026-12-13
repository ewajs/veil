import { defineConfig } from '@playwright/test';

/** Port of the production preview the tests run against (served under /veil/, as on Pages). */
const PORT = 4517;

/**
 * Chrome on Linux still hides WebGPU behind these flags (on an NVIDIA RTX 3070 Ti with no flags the
 * adapter is null). macOS and Windows need none.
 */
const LINUX_WEBGPU_ARGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan'];

/**
 * Browser tests, run locally only: CI has no GPU. Real Chrome, headed, on a machine with a GPU.
 * Strict: without a WebGPU adapter every test fails, because the GPU path is what they check.
 * Take the shared GPU lock first (see CLAUDE.md).
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  // One GPU, one browser at a time: parallel WebGPU pages slow each other down and skew fps.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}/veil/`,
    channel: 'chrome',
    headless: false,
    viewport: { width: 1280, height: 800 },
    trace: 'off',
    launchOptions: { args: process.platform === 'linux' ? LINUX_WEBGPU_ARGS : [] },
  },
  webServer: {
    command: `npm run build:demo && npx vite preview --config demo/vite.config.ts --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/veil/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
