import { describe, expect, it } from 'vitest';
import { colorGrid } from './coloring';

describe('grid coloring', () => {
  for (const kind of ['stretch', 'bend'] as const) {
    it(`never gives two ${kind} constraints of one color a shared moving vertex`, () => {
      const grid = colorGrid(8, kind);
      const pinned = new Set([8 * 9, 8 * 9 + 8]);
      const seen = new Map<string, number>();
      for (const c of grid.constraints) {
        for (const v of c.vertices) {
          if (pinned.has(v)) continue;
          const key = `${c.color}:${v}`;
          seen.set(key, (seen.get(key) ?? 0) + 1);
        }
      }
      expect(Math.max(...seen.values())).toBe(1);
    });
  }

  it('needs about the same number of colors whatever the size', () => {
    const small = colorGrid(6, 'stretch').colors;
    const large = colorGrid(30, 'stretch').colors;
    expect(large - small).toBeLessThanOrEqual(2);
  });
});
