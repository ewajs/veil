import { defineConfig } from 'vite';

/** Library build: one ES module, WGSL inlined through `?raw` imports. */
export default defineConfig({
  build: {
    outDir: 'dist/lib',
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: () => 'veil.js',
    },
  },
});
