import { describe, expect, it } from 'vitest';
import { createGrid } from '../meshes/grid';
import { buildAttachments, NO_ANCHOR } from './attachments';

describe('long-range attachments', () => {
  const g = createGrid({ width: 1, height: 1, columns: 10, rows: 10, center: [0, 0, 0] });
  const top = 10 * g.stride;
  const corners = new Set([top, top + 10]);

  it('ties each vertex to its nearest pinned vertex', () => {
    const a = buildAttachments(g.positions, g.triangles, (v) => corners.has(v));
    expect(a.anchor[0]).toBe(top); // bottom left → top left
    expect(a.anchor[10]).toBe(top + 10); // bottom right → top right
    expect(a.distance[0]).toBeCloseTo(1, 5); // straight down the edge
  });

  it('never measures less than the straight-line distance', () => {
    const a = buildAttachments(g.positions, g.triangles, (v) => corners.has(v));
    const p = g.positions;
    for (let v = 0; v < p.length / 3; v++) {
      if (a.anchor[v] === NO_ANCHOR) continue;
      const w = a.anchor[v];
      const straight = Math.hypot(p[3 * v] - p[3 * w], p[3 * v + 1] - p[3 * w + 1]);
      expect(a.distance[v]).toBeGreaterThanOrEqual(straight - 1e-6);
      expect(a.distance[v]).toBeLessThan(straight * 1.1); // the grid's diagonals keep paths close
    }
  });

  it('gives pinned vertices, and cloths without pins, no anchor', () => {
    const a = buildAttachments(g.positions, g.triangles, (v) => corners.has(v));
    expect(a.anchor[top]).toBe(NO_ANCHOR);
    const none = buildAttachments(g.positions, g.triangles, () => false);
    expect(none.anchor.every((x) => x === NO_ANCHOR)).toBe(true);
  });
});
