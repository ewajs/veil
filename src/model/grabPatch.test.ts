import { describe, expect, it } from 'vitest';
import { createGrid } from '../meshes/grid';
import { buildGrabPatch, GRAB_PATCH_MAX } from './grabPatch';

describe('grab patch', () => {
  const g = createGrid({ width: 1, height: 1, columns: 50, rows: 50, center: [0, 0, 0] });
  const center = 25 * g.stride + 25;

  it('holds the vertices within the radius along the fabric, nearest first, firmest nearest', () => {
    const patch = buildGrabPatch(g.positions, g.triangles, center, 0.05);
    expect(patch.vertices.length).toBeGreaterThan(10);
    expect([...patch.vertices]).not.toContain(center);
    for (let k = 1; k < patch.falloff.length; k++) {
      expect(patch.falloff[k]).toBeLessThanOrEqual(patch.falloff[k - 1]);
    }
    expect(patch.falloff[0]).toBeCloseTo(1 - 0.02 / 0.05, 5); // a neighbor 2 cm away
    expect(Math.min(...patch.falloff)).toBeGreaterThan(0);
  });

  it('follows the fabric, not space: a sheet 1 cm away is left out', () => {
    // Two copies of the grid, the second 1 cm behind the first and not connected to it.
    const n = g.positions.length / 3;
    const positions = new Float32Array(2 * g.positions.length);
    positions.set(g.positions);
    positions.set(g.positions, g.positions.length);
    for (let v = n; v < 2 * n; v++) positions[3 * v + 2] -= 0.01;
    const triangles = new Uint32Array(2 * g.triangles.length);
    triangles.set(g.triangles);
    triangles.set(
      g.triangles.map((v) => v + n),
      g.triangles.length,
    );
    const patch = buildGrabPatch(positions, triangles, center, 0.05);
    expect(patch.vertices.length).toBeGreaterThan(10);
    expect(Math.max(...patch.vertices)).toBeLessThan(n);
  });

  it(`keeps at most ${GRAB_PATCH_MAX} vertices`, () => {
    const patch = buildGrabPatch(g.positions, g.triangles, center, 0.5);
    expect(patch.vertices.length).toBe(GRAB_PATCH_MAX);
  });
});
