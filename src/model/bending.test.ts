import { describe, expect, it } from 'vitest';
import { createGrid } from '../meshes/grid';
import { dihedralAngle } from '../sim/bend';
import { buildBendingStencils } from './bending';

interface Mesh {
  positions: Float32Array;
  triangles: Uint32Array;
}

/** A 1 m square of near-equilateral triangles in the xz plane, `n` triangles across. */
function equilateral(n: number): Mesh {
  const a = 1 / n;
  const h = (a * Math.sqrt(3)) / 2;
  const rows = Math.round(1 / h);
  const cols = n + 1;
  const positions: number[] = [];
  const triangles: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= n; c++) positions.push(c * a + (r % 2 ? a / 2 : 0) - 0.5, 0, r * h - 0.5);
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * cols + c;
      const j = i + cols;
      if (r % 2 === 0) triangles.push(i, j, i + 1, i + 1, j, j + 1);
      else triangles.push(i, j, j + 1, i, j + 1, i + 1);
    }
  }
  return { positions: Float32Array.from(positions), triangles: Uint32Array.from(triangles) };
}

/** Area of a flat mesh in the xz plane. */
function flatArea({ positions: p, triangles: t }: Mesh): number {
  let area = 0;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i], t[i + 1], t[i + 2]];
    const ux = p[3 * b] - p[3 * a];
    const uz = p[3 * b + 2] - p[3 * a + 2];
    const wx = p[3 * c] - p[3 * a];
    const wz = p[3 * c + 2] - p[3 * a + 2];
    area += Math.abs(ux * wz - uz * wx) / 2;
  }
  return area;
}

/**
 * Rolls a flat mesh into a cylinder of curvature `kappa` whose bending direction makes `angle` with
 * x, and returns `Σ weight·θ² / ∫κ² dA`: 1 when the hinges reproduce the plate's bending energy.
 */
function energyRatio(mesh: Mesh, angle: number, kappa = 1): number {
  const p = mesh.positions.slice();
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  for (let v = 0; v < p.length / 3; v++) {
    const s = p[3 * v] * ca + p[3 * v + 2] * sa; // along the bend
    const t = -p[3 * v] * sa + p[3 * v + 2] * ca; // along the cylinder's axis
    const x = Math.sin(s * kappa) / kappa;
    p[3 * v] = x * ca - t * sa;
    p[3 * v + 1] = (1 - Math.cos(s * kappa)) / kappa;
    p[3 * v + 2] = x * sa + t * ca;
  }
  const stencils = buildBendingStencils(p, mesh.triangles, 'flat');
  let sum = 0;
  for (let i = 0; i < stencils.count; i++) {
    const [p0, p1, p2, p3] = stencils.indices.subarray(4 * i, 4 * i + 4);
    const theta = dihedralAngle(p, 3, p0, p1, p2, p3);
    sum += stencils.weight[i] * theta * theta;
  }
  return sum / (kappa * kappa * flatArea(mesh));
}

const DEG = Math.PI / 180;

describe('bending stencils', () => {
  it('give an equilateral mesh the plate bending energy in every direction', () => {
    const mesh = equilateral(60);
    for (const deg of [0, 15, 30, 45, 60, 90]) {
      expect(energyRatio(mesh, deg * DEG)).toBeCloseTo(1, 1); // the boundary row has no hinges
    }
  });

  it('give the same energy at every resolution', () => {
    const coarse = energyRatio(equilateral(20), 30 * DEG);
    const fine = energyRatio(equilateral(80), 30 * DEG);
    expect(Math.abs(fine - coarse)).toBeLessThan(0.05);
  });

  it('are stiffer along a grid’s diagonals (a property of the grid, not of the fabric)', () => {
    const grid = createGrid({ width: 1, height: 1, columns: 60, rows: 60, plane: 'xz' });
    expect(energyRatio(grid, 0)).toBeCloseTo(1, 1);
    expect(energyRatio(grid, 45 * DEG)).toBeGreaterThan(1.4);
    expect(energyRatio(grid, 45 * DEG)).toBeLessThan(1.6);
  });

  it('remember the mesh angle on request', () => {
    const mesh = equilateral(10);
    const p = mesh.positions;
    for (let v = 0; v < p.length / 3; v++) p[3 * v + 1] = p[3 * v] * p[3 * v];
    const flat = buildBendingStencils(p, mesh.triangles, 'flat');
    const curved = buildBendingStencils(p, mesh.triangles, 'mesh');
    expect(Math.max(...flat.restAngle.map(Math.abs))).toBe(0);
    expect(Math.max(...curved.restAngle.map(Math.abs))).toBeGreaterThan(0.05);
  });
});
