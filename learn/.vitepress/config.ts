import { defineConfig } from 'vitepress';

/** The guide's chapters, in reading order. Chapters appear as the milestones that use them land. */
const guide = [
  { text: 'Start here', link: '/guide/' },
  { text: '1. What a cloth simulator does', link: '/guide/simulation' },
  { text: '2. Stepping through time', link: '/guide/time-steps' },
  { text: '3. Keeping fabric together', link: '/guide/constraints' },
  { text: '4. Woven fabric', link: '/guide/fabric' },
  { text: '5. Bending', link: '/guide/bending' },
  { text: '6. Coming to rest', link: '/guide/rest' },
  { text: '7. Wind', link: '/guide/wind' },
  { text: '8. Solving in parallel', link: '/guide/parallel' },
  { text: '9. Collisions and friction', link: '/guide/collisions' },
  { text: '10. Holding and grabbing', link: '/guide/holding' },
  { text: '11. Self-collision', link: '/guide/self-collision' },
];

/** Precise pages: the math, the GPU layout, every parameter. */
const reference = [
  { text: 'Solver', link: '/reference/solver' },
  { text: 'Parameters', link: '/reference/parameters' },
  { text: 'GPU data layout', link: '/reference/gpu' },
  { text: 'Bibliography', link: '/reference/bibliography' },
];

/**
 * The learning site: how Veil works, from zero, with interactive explorers that run the real CPU
 * solver in the page. Served at /veil/learn/ next to the demo (/veil/) and the API reference
 * (/veil/api/).
 */
export default defineConfig({
  base: '/veil/learn/',
  outDir: '../dist/site/learn',
  title: 'Veil',
  description: 'How a real-time cloth simulator works, from zero.',
  lang: 'en',
  cleanUrls: false,
  lastUpdated: false,
  // Links out of the site to the demo (/veil/) and the API reference (/veil/api/), built separately.
  ignoreDeadLinks: [/^\/\.\.\//],
  // Equations render to SVG at build time (MathJax); no math JavaScript runs in the page.
  markdown: { math: true },
  head: [['link', { rel: 'icon', href: '/veil/learn/favicon.svg', type: 'image/svg+xml' }]],
  themeConfig: {
    logo: '/favicon.svg',
    siteTitle: 'Veil · Learn',
    nav: [
      { text: 'Guide', link: '/guide/' },
      { text: 'Reference', link: '/reference/solver' },
      { text: 'Demo', link: '/../', target: '_self' },
      { text: 'API', link: '/../api/', target: '_self' },
    ],
    sidebar: [
      { text: 'Guide', items: guide },
      { text: 'Reference', items: reference },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/ewajs/veil' }],
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    footer: { message: 'MIT licensed · © 2026 Ezequiel Wajs' },
  },
  vite: {
    // Explorers import the solver straight from src/; its WGSL is not needed but resolves fine.
    server: { port: 5492, strictPort: true },
  },
});
