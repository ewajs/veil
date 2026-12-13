import { describe, expect, it } from 'vitest';
import { createGrid } from '../meshes/grid';
import { buildClothModel } from './cloth';
import { buildLayout, VERTEX_ALIGNMENT } from './layout';

describe('buildLayout', () => {
  const a = buildClothModel(createGrid({ width: 1, height: 1, columns: 3, rows: 3 }));
  const b = buildClothModel(createGrid({ width: 1, height: 1, columns: 9, rows: 9 }));
  const layout = buildLayout([a, b]);

  it('starts every cloth at an aligned vertex, so its output range is 256-byte aligned', () => {
    for (const r of layout.ranges) {
      expect(r.vertexStart % VERTEX_ALIGNMENT).toBe(0);
      expect((12 * r.vertexStart) % 256).toBe(0);
    }
    expect(layout.ranges[1].triangleStart).toBe(a.triangleCount);
  });

  it('offsets triangle indices into world vertex numbers', () => {
    const t0 = layout.ranges[1].triangleStart;
    expect(layout.triangles[4 * t0]).toBe(layout.ranges[1].vertexStart + b.triangles[0]);
    expect(layout.triangles[4 * t0 + 3]).toBe(1);
  });

  it('keeps padding vertices massless and without triangles', () => {
    const pad = a.vertexCount; // first padding vertex after cloth a
    expect(layout.restState[4 * pad + 3]).toBe(0);
    expect(layout.vertexTriangleStart[pad + 1] - layout.vertexTriangleStart[pad]).toBe(0);
  });

  it('builds world adjacency that matches each cloth', () => {
    const r = layout.ranges[1];
    const v = 5;
    const world = layout.vertexTriangles.subarray(
      layout.vertexTriangleStart[r.vertexStart + v],
      layout.vertexTriangleStart[r.vertexStart + v + 1],
    );
    const local = b.vertexTriangles.subarray(
      b.vertexTriangleStart[v],
      b.vertexTriangleStart[v + 1],
    );
    expect(Array.from(world)).toEqual(Array.from(local, (t) => t + r.triangleStart));
  });
});
