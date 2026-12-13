import { describe, expect, it } from 'vitest';
import { createGrid } from '../meshes/grid';
import { createCpuWorld } from './CpuWorld';

/**
 * Velocities are rebuilt each substep from two nearby float32 positions, so they carry a relative
 * rounding error near 1e-4 over a few hundred substeps: compare relatively.
 */
function expectRelative(actual: number, expected: number, tolerance = 1e-3): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance * Math.abs(expected));
}

/** A small cloth with no damping, so free fall follows the closed form. */
const grid = {
  ...createGrid({ width: 1, height: 1, columns: 4, rows: 4 }),
  material: { damping: 0 },
};

describe('CpuWorld (free fall)', () => {
  it('falls as semi-implicit Euler predicts', () => {
    const world = createCpuWorld({ substepDt: 1 / 600 });
    const cloth = world.addCloth(grid);
    const frames = 30;
    for (let f = 0; f < frames; f++) world.step(1 / 60);
    // n substeps of h: v_k = k g h, x_n = x_0 + g h² n (n + 1) / 2.
    const n = frames * 10;
    const h = 1 / 600;
    const expected = grid.positions[1] - 9.81 * h * h * ((n * (n + 1)) / 2);
    expectRelative(world.positions(cloth)[1], expected);
    expectRelative(world.velocities(cloth)[1], -9.81 * n * h);
  });

  it('keeps pinned vertices in place', () => {
    const world = createCpuWorld();
    const cloth = world.addCloth({ ...grid, pinned: new Uint32Array([0]) });
    for (let f = 0; f < 10; f++) world.step(1 / 60);
    const p = world.positions(cloth);
    expect([p[0], p[1], p[2]]).toEqual([grid.positions[0], grid.positions[1], grid.positions[2]]);
  });

  it('keeps a cloth falling when another is added or removed', () => {
    const world = createCpuWorld();
    const a = world.addCloth(grid);
    for (let f = 0; f < 10; f++) world.step(1 / 60);
    const before = world.positions(a);
    const b = world.addCloth(grid);
    expect(world.positions(a)).toEqual(before);
    expect(world.positions(b)).toEqual(grid.positions);
    world.removeCloth(b);
    expect(world.positions(a)).toEqual(before);
    world.step(1 / 60);
    expectRelative(world.velocities(a)[1], -9.81 * (11 / 60));
  });

  it('resets a cloth to rest', () => {
    const world = createCpuWorld();
    const cloth = world.addCloth(grid);
    for (let f = 0; f < 10; f++) world.step(1 / 60);
    world.reset(cloth);
    expect(world.positions(cloth)).toEqual(grid.positions);
    expect(world.velocities(cloth).every((v) => v === 0)).toBe(true);
  });

  it('computes unit normals facing +z for a flat grid in xy', () => {
    const world = createCpuWorld();
    const cloth = world.addCloth(grid);
    const n = world.normals(cloth);
    for (let v = 0; v < n.length / 3; v++) expect(n[3 * v + 2]).toBeCloseTo(1, 6);
  });
});
