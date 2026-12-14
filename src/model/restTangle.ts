/**
 * Crossings sewn into the rest shape where pieces meet: an edge that passes through a triangle of a
 * self-colliding cloth already at rest, no more than {@link SEAM_RINGS} edges from it. Where three
 * pieces meet at a seam (a hood, the front panels and the body at a neckline), the mesh can't
 * always avoid them, and pushing them apart every substep only fights the stretch constraints: a
 * hoodie's did, stretching its small triangles and untangling the same vertices forever. Untangling
 * leaves them alone, as self-collision leaves alone the pairs that touch at rest. Crossings at rest
 * farther apart (a collar meshed through the panels) are flaws of the mesh, and untangling undoes
 * them.
 */
import { pierce } from '../sim/untangle';

/** How many edges apart an edge and a triangle crossing at rest may be to count as a seam's. */
export const SEAM_RINGS = 2;

/** Whether some vertex of `targets` is within `rings` edges of vertex `from`. */
function near(
  from: number,
  targets: readonly number[],
  rings: number,
  triangles: Uint32Array,
  vertexTriangleStart: Uint32Array,
  vertexTriangles: Uint32Array,
): boolean {
  let front = [from];
  const seen = new Set(front);
  for (let r = 0; r < rings; r++) {
    const next: number[] = [];
    for (const v of front) {
      for (let k = vertexTriangleStart[v]; k < vertexTriangleStart[v + 1]; k++) {
        for (let e = 0; e < 3; e++) {
          const u = triangles[4 * vertexTriangles[k] + e];
          if (seen.has(u)) continue;
          if (targets.includes(u)) return true;
          seen.add(u);
          next.push(u);
        }
      }
    }
    front = next;
  }
  return false;
}

/**
 * Per vertex, 1 where it is an end of an edge that passes through a triangle at rest within
 * {@link SEAM_RINGS} edges of it, or a corner of such a triangle; else 0. `positions` is `[x, y, z,
 * w]` per vertex, `triangles` four entries per triangle (three corners and the cloth), with the
 * vertex→triangle lists; only vertices with `selfCloth` set take part.
 */
export function findRestTangled(
  positions: Float32Array,
  triangles: Uint32Array,
  selfCloth: Uint32Array,
  vertexCount: number,
  vertexTriangleStart: Uint32Array,
  vertexTriangles: Uint32Array,
): Uint32Array<ArrayBuffer> {
  const tangled = new Uint32Array(Math.max(1, vertexCount));
  const triangleCount = triangles.length / 4;
  // Triangles into a grid of cells as large as the largest triangle, by bounding box.
  let cell = 0;
  const box = new Float64Array(6 * triangleCount);
  for (let t = 0; t < triangleCount; t++) {
    if (!selfCloth[triangles[4 * t]]) continue;
    for (let c = 0; c < 3; c++) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < 3; k++) {
        const x = positions[4 * triangles[4 * t + k] + c];
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
      box[6 * t + c] = lo;
      box[6 * t + 3 + c] = hi;
      cell = Math.max(cell, hi - lo);
    }
  }
  if (!(cell > 0)) return tangled;
  const grid = new Map<string, number[]>();
  const cellsOf = (lo: ArrayLike<number>, hi: ArrayLike<number>, each: (key: string) => void) => {
    const a = [0, 1, 2].map((c) => Math.floor(lo[c] / cell));
    const b = [0, 1, 2].map((c) => Math.floor(hi[c] / cell));
    for (let i = a[0]; i <= b[0]; i++) {
      for (let j = a[1]; j <= b[1]; j++) {
        for (let k = a[2]; k <= b[2]; k++) each(`${i},${j},${k}`);
      }
    }
  };
  for (let t = 0; t < triangleCount; t++) {
    if (!selfCloth[triangles[4 * t]]) continue;
    cellsOf(box.subarray(6 * t, 6 * t + 3), box.subarray(6 * t + 3, 6 * t + 6), (key) => {
      const list = grid.get(key);
      if (list) list.push(t);
      else grid.set(key, [t]);
    });
  }
  // Every edge, once, against the triangles in the cells its box touches.
  const seen = new Set<number>();
  const tested = new Int32Array(triangleCount).fill(-1);
  let edgeId = 0;
  for (let t = 0; t < triangleCount; t++) {
    if (!selfCloth[triangles[4 * t]]) continue;
    for (let e = 0; e < 3; e++) {
      const a = triangles[4 * t + e];
      const b = triangles[4 * t + ((e + 1) % 3)];
      const key = Math.min(a, b) * vertexCount + Math.max(a, b);
      if (seen.has(key)) continue;
      seen.add(key);
      const id = edgeId++;
      const lo = [0, 1, 2].map((c) => Math.min(positions[4 * a + c], positions[4 * b + c]));
      const hi = [0, 1, 2].map((c) => Math.max(positions[4 * a + c], positions[4 * b + c]));
      cellsOf(lo, hi, (cellKey) => {
        for (const s of grid.get(cellKey) ?? []) {
          if (tested[s] === id) continue;
          tested[s] = id;
          const [i, j, k] = [triangles[4 * s], triangles[4 * s + 1], triangles[4 * s + 2]];
          if (a === i || a === j || a === k || b === i || b === j || b === k) continue;
          if (!pierce(positions, a, b, i, j, k)) continue;
          const corners = [i, j, k];
          const args = [triangles, vertexTriangleStart, vertexTriangles] as const;
          if (!near(a, corners, SEAM_RINGS, ...args) && !near(b, corners, SEAM_RINGS, ...args)) {
            continue;
          }
          for (const v of [a, b, i, j, k]) tangled[v] = 1;
        }
      });
    }
  }
  return tangled;
}
