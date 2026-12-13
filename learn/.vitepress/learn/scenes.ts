/**
 * Scenes for the guide's cloth explorers, built from Veil's own pieces and run on its CPU solver.
 * Small meshes, so they run in real time in a page.
 */
import { createGrid } from '../../../src/meshes/grid';
import type { ClothSpec, Material } from '../../../src/types';

/** A square cloth `size` m wide, `cells` × `cells`, hanging from its whole top edge. */
export function hangingCloth(
  cells: number,
  size: number,
  centerX: number,
  material: Material,
  pins: 'edge' | 'corners' = 'edge',
): ClothSpec {
  const g = createGrid({
    width: size,
    height: size,
    columns: cells,
    rows: cells,
    center: [centerX, 1.5 - size / 2, 0],
  });
  const top = cells * g.stride;
  const pinned =
    pins === 'edge'
      ? Uint32Array.from({ length: g.stride }, (_, i) => top + i)
      : Uint32Array.from([top, top + cells]);
  return { positions: g.positions, triangles: g.triangles, uvs: g.uvs, pinned, material };
}

/** Length of {@link cantileverStrip}, meters, and of its clamped end. */
export const STRIP = { length: 0.12, clamp: 0.02, width: 0.04 };

/**
 * A strip held flat over its first few centimeters and sticking out horizontally along +x, at
 * height 1 m: how far its tip droops shows how stiff it is against bending.
 */
export function cantileverStrip(cells: number, material: Material): ClothSpec {
  const g = createGrid({
    width: STRIP.length,
    height: STRIP.width,
    columns: cells,
    rows: Math.max(2, Math.round((cells * STRIP.width) / STRIP.length)),
    plane: 'xz',
    center: [STRIP.length / 2, 1, 0],
  });
  const pinned: number[] = [];
  for (let v = 0; v < g.positions.length / 3; v++) {
    if (g.positions[3 * v] < STRIP.clamp + 1e-6) pinned.push(v);
  }
  return {
    positions: g.positions,
    triangles: g.triangles,
    uvs: g.uvs,
    pinned: Uint32Array.from(pinned),
    material,
  };
}

/** A flag `width` × `height` m held along its left edge (the pole at x = 0), top at y = 1.8. */
export function flag(columns: number, rows: number, material: Material): ClothSpec {
  const width = 1.2;
  const height = 0.8;
  const g = createGrid({ width, height, columns, rows, center: [width / 2, 1.8 - height / 2, 0] });
  const pinned = Uint32Array.from({ length: rows + 1 }, (_, j) => j * g.stride);
  return { positions: g.positions, triangles: g.triangles, uvs: g.uvs, pinned, material };
}

/** Mean height of the vertices whose rest height is the lowest (the hem). */
export function hemHeight(spec: ClothSpec, positions: Float32Array): number {
  let low = Infinity;
  for (let v = 0; v < spec.positions.length / 3; v++)
    low = Math.min(low, spec.positions[3 * v + 1]);
  let sum = 0;
  let n = 0;
  for (let v = 0; v < spec.positions.length / 3; v++) {
    if (spec.positions[3 * v + 1] < low + 1e-6) {
      sum += positions[3 * v + 1];
      n++;
    }
  }
  return sum / n;
}

/** Lowest height of any vertex. */
export function lowestPoint(positions: Float32Array): number {
  let y = Infinity;
  for (let v = 0; v < positions.length / 3; v++) y = Math.min(y, positions[3 * v + 1]);
  return y;
}
