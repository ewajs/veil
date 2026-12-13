import { describe, expect, it } from 'vitest';
import { createGrid } from '../meshes/grid';
import { buildClothModel } from './cloth';

describe('buildClothModel', () => {
  const grid = createGrid({ width: 2, height: 1, columns: 4, rows: 3 });

  it('shares the total mass, area × density, among the vertices', () => {
    const model = buildClothModel({ ...grid, material: { density: 0.2 } });
    const total = Array.from(model.invMass).reduce((sum, w) => sum + 1 / w, 0);
    expect(total).toBeCloseTo(2 * 1 * 0.2, 6);
  });

  it('gives pinned vertices zero inverse mass', () => {
    const model = buildClothModel({ ...grid, pinned: new Uint32Array([0, 4]) });
    expect(model.invMass[0]).toBe(0);
    expect(model.invMass[4]).toBe(0);
    expect(model.invMass[1]).toBeGreaterThan(0);
  });

  it('lists every triangle under each of its vertices', () => {
    const model = buildClothModel(grid);
    for (let t = 0; t < model.triangleCount; t++) {
      for (let k = 0; k < 3; k++) {
        const v = model.triangles[3 * t + k];
        const list = model.vertexTriangles.subarray(
          model.vertexTriangleStart[v],
          model.vertexTriangleStart[v + 1],
        );
        expect(Array.from(list)).toContain(t);
      }
    }
    expect(model.vertexTriangleStart[model.vertexCount]).toBe(3 * model.triangleCount);
  });

  it('rejects broken meshes', () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(() => buildClothModel({ positions, triangles: new Uint32Array([0, 1, 3]) })).toThrow();
    expect(() => buildClothModel({ positions, triangles: new Uint32Array([0, 1, 1]) })).toThrow();
    expect(() => buildClothModel({ positions, triangles: new Uint32Array([0, 1]) })).toThrow();
  });
});
