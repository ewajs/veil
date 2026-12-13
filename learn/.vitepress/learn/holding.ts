/**
 * A cloth hanging by its two top corners, with and without long-range attachments, for the guide's
 * "Holding and grabbing" chapter.
 */
import { createCpuWorld } from '../../../src/cpu/CpuWorld';
import { createGrid } from '../../../src/meshes/grid';
import type { ClothSpec } from '../../../src/types';

/** Size of {@link cornerHang}'s square, meters, and the height of its pins. */
export const CORNER_HANG = { size: 0.6, height: 1.5 };

/**
 * A 60 cm square held by the two corners of its back edge, starting flat and level at 1.5 m (so it
 * swings down when let go), centered at `x`, with or without long-range attachments.
 */
export function cornerHang(x: number, attachments: boolean, cells = 16): ClothSpec {
  const { size, height } = CORNER_HANG;
  const g = createGrid({
    width: size,
    height: size,
    columns: cells,
    rows: cells,
    plane: 'xz',
    center: [x, height, 0],
  });
  const p = g.positions;
  const pinned: number[] = [];
  for (let v = 0; v < p.length / 3; v++) {
    const back = p[3 * v + 2] < -size / 2 + 1e-6;
    const side = Math.abs(Math.abs(p[3 * v] - x) - size / 2) < 1e-6;
    if (back && side) pinned.push(v);
  }
  return {
    positions: p,
    triangles: g.triangles,
    uvs: g.uvs,
    pinned: Uint32Array.from(pinned),
    material: { damping: 1 },
    attachments,
  };
}

/** The most any triangle edge is stretched, as current length over rest length. */
export function maxStretch(spec: ClothSpec, positions: Float32Array): number {
  const r = spec.positions;
  const t = spec.triangles;
  const length = (p: ArrayLike<number>, a: number, b: number) =>
    Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
  let most = 0;
  for (let f = 0; f < t.length / 3; f++) {
    for (let k = 0; k < 3; k++) {
      const a = t[3 * f + k];
      const b = t[3 * f + ((k + 1) % 3)];
      most = Math.max(most, length(positions, a, b) / length(r, a, b));
    }
  }
  return most;
}

/** Hangs {@link cornerHang} for `seconds` and returns its {@link maxStretch}. */
export function settledStretch(attachments: boolean, seconds: number): number {
  const world = createCpuWorld();
  const spec = cornerHang(0, attachments);
  const cloth = world.addCloth(spec);
  for (let f = 0; f < Math.round(seconds * 60); f++) world.step(1 / 60);
  return maxStretch(spec, world.positions(cloth));
}
