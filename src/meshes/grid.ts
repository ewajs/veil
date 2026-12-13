import type { Vec3 } from '../types';

/** Options for {@link createGrid}. */
export interface GridOptions {
  /** Size along the grid's first axis (u), meters. */
  readonly width: number;
  /** Size along the grid's second axis (v), meters. */
  readonly height: number;
  /** Quads along u (vertices: `columns + 1`). */
  readonly columns: number;
  /** Quads along v (vertices: `rows + 1`). */
  readonly rows: number;
  /**
   * Plane the grid lies in: `'xy'` hangs like a curtain (u along +x, v along +y), `'xz'` lies flat
   * like a tablecloth (u along +x, v along −z). Default `'xy'`.
   */
  readonly plane?: 'xy' | 'xz';
  /** Position of the grid's center. Default the origin. */
  readonly center?: Vec3;
}

/** A rectangular mesh of triangles. */
export interface GridMesh {
  /** `[x, y, z]` per vertex, meters. Vertex `(i, j)` (column i, row j) is number `j * (columns + 1) + i`. */
  readonly positions: Float32Array;
  /** Three indices per triangle, counter-clockwise seen from +z (`'xy'`) or +y (`'xz'`). */
  readonly triangles: Uint32Array;
  /** `[u, v]` per vertex, from 0 to 1 across the grid. */
  readonly uvs: Float32Array;
  /** Vertices per row (`columns + 1`). */
  readonly stride: number;
}

/**
 * A rectangular grid of `columns × rows` quads, each split into two triangles along alternating
 * diagonals, so the mesh has no preferred diagonal direction (a uniform split makes cloth fold more
 * easily one way than the other).
 */
export function createGrid(options: GridOptions): GridMesh {
  const { width, height, columns, rows } = options;
  const plane = options.plane ?? 'xy';
  const [cx, cy, cz] = options.center ?? [0, 0, 0];
  const stride = columns + 1;
  const positions = new Float32Array(3 * stride * (rows + 1));
  const uvs = new Float32Array(2 * stride * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const v = j * stride + i;
      const u = i / columns;
      const w = j / rows;
      const a = (u - 0.5) * width;
      const b = (w - 0.5) * height;
      positions[3 * v] = cx + a;
      positions[3 * v + 1] = plane === 'xy' ? cy + b : cy;
      positions[3 * v + 2] = plane === 'xy' ? cz : cz - b;
      uvs[2 * v] = u;
      uvs[2 * v + 1] = w;
    }
  }
  const triangles = new Uint32Array(6 * columns * rows);
  let t = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if ((i + j) % 2 === 0) {
        triangles.set([a, b, d, a, d, c], t);
      } else {
        triangles.set([a, b, c, b, d, c], t);
      }
      t += 6;
    }
  }
  return { positions, triangles, uvs, stride };
}
