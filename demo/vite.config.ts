import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * The demo site, served under /veil/ as on GitHub Pages. Builds into dist/site, where the learning
 * site (dist/site/learn) and the API reference (dist/site/api) join it.
 */
export default defineConfig({
  root: import.meta.dirname,
  base: '/veil/',
  // `three` resolves to its WebGPU build so there is one copy of three's core.
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  server: { port: 5491, strictPort: true },
  preview: { port: 4517, strictPort: true },
  build: {
    outDir: resolve(import.meta.dirname, '../dist/site'),
    emptyOutDir: true,
    // three.js alone is ~1 MB minified; the demo is a showcase, not a product page.
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        harness: resolve(import.meta.dirname, 'harness.html'),
      },
    },
  },
});
