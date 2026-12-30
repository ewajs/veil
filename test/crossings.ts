/**
 * Self-intersection of a triangle mesh, for tests: shared by the unit tests and the browser harness
 * (which counts it on the GPU's result).
 */

/** Whether segment `a–b` passes through triangle `i, j, k` (positions `[x, y, z]` per vertex). */
function segmentHitsTriangle(
  p: Float32Array,
  a: number,
  b: number,
  i: number,
  j: number,
  k: number,
): boolean {
  const at = (n: number, c: number) => p[3 * n + c];
  const sub = (m: number, n: number) => [0, 1, 2].map((c) => at(m, c) - at(n, c));
  const cross = (x: number[], y: number[]) => [
    x[1] * y[2] - x[2] * y[1],
    x[2] * y[0] - x[0] * y[2],
    x[0] * y[1] - x[1] * y[0],
  ];
  const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const n = cross(sub(j, i), sub(k, i));
  const da = dot(sub(a, i), n);
  const db = dot(sub(b, i), n);
  if (da * db > 0 || da === db) return false;
  const s = da / (da - db);
  const x = [0, 1, 2].map((c) => at(a, c) + s * (at(b, c) - at(a, c)));
  const side = (m: number, o: number) =>
    dot(
      cross(
        sub(o, m),
        [0, 1, 2].map((c) => x[c] - at(m, c)),
      ),
      n,
    );
  const [s1, s2, s3] = [side(i, j), side(j, k), side(k, i)];
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
}

/**
 * Edges of a mesh that pass through a triangle they don't touch: the measure of self-intersection
 * (the same one Cloth's gate counts). `triangles` holds three indices per triangle.
 */
export function crossingEdges(triangles: Uint32Array, p: Float32Array): number {
  const edges = new Map<number, [number, number]>();
  const n = p.length / 3;
  for (let t = 0; t < triangles.length / 3; t++) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[3 * t + k];
      const b = triangles[3 * t + ((k + 1) % 3)];
      edges.set(Math.min(a, b) * n + Math.max(a, b), [a, b]);
    }
  }
  // Bounding boxes first: most pairs are far apart.
  const T = triangles.length / 3;
  const box = new Float32Array(6 * T);
  for (let t = 0; t < T; t++) {
    for (let c = 0; c < 3; c++) {
      const v = [0, 1, 2].map((k) => p[3 * triangles[3 * t + k] + c]);
      box[6 * t + c] = Math.min(...v);
      box[6 * t + 3 + c] = Math.max(...v);
    }
  }
  let count = 0;
  for (const [a, b] of edges.values()) {
    const lo = [0, 1, 2].map((c) => Math.min(p[3 * a + c], p[3 * b + c]));
    const hi = [0, 1, 2].map((c) => Math.max(p[3 * a + c], p[3 * b + c]));
    for (let t = 0; t < T; t++) {
      if (
        lo[0] > box[6 * t + 3] ||
        hi[0] < box[6 * t] ||
        lo[1] > box[6 * t + 4] ||
        hi[1] < box[6 * t + 1] ||
        lo[2] > box[6 * t + 5] ||
        hi[2] < box[6 * t + 2]
      ) {
        continue;
      }
      const [i, j, k] = [triangles[3 * t], triangles[3 * t + 1], triangles[3 * t + 2]];
      if (a === i || a === j || a === k || b === i || b === j || b === k) continue;
      if (segmentHitsTriangle(p, a, b, i, j, k)) {
        count++;
        break;
      }
    }
  }
  return count;
}

/** {@link crossingEdges} over several meshes taken as one (each `[triangles, positions]`). */
export function crossingEdgesOfAll(meshes: readonly [Uint32Array, Float32Array][]): number {
  const triangles: number[] = [];
  const positions: number[] = [];
  for (const [t, p] of meshes) {
    const base = positions.length / 3;
    for (const v of t) triangles.push(v + base);
    for (const x of p) positions.push(x);
  }
  return crossingEdges(Uint32Array.from(triangles), Float32Array.from(positions));
}

/**
 * How far the points of `upper` are above the sheet `triangles`, `lower`, where that is least,
 * meters: straight up, at the points over or under the sheet. Negative if any is below it.
 */
export function leastGapAbove(
  triangles: Uint32Array,
  lower: Float32Array,
  upper: Float32Array,
): number {
  let least = Infinity;
  for (let i = 0; i < upper.length; i += 3) {
    const [x, y, z] = upper.subarray(i, i + 3);
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = [3 * triangles[t], 3 * triangles[t + 1], 3 * triangles[t + 2]];
      // The point's barycentric coordinates in the triangle, both seen from above.
      const [ux, uz] = [lower[b] - lower[a], lower[b + 2] - lower[a + 2]];
      const [vx, vz] = [lower[c] - lower[a], lower[c + 2] - lower[a + 2]];
      const area = ux * vz - vx * uz;
      const u = ((x - lower[a]) * vz - vx * (z - lower[a + 2])) / area;
      const v = (ux * (z - lower[a + 2]) - (x - lower[a]) * uz) / area;
      if (!(u >= 0 && v >= 0 && u + v <= 1)) continue;
      const height = (1 - u - v) * lower[a + 1] + u * lower[b + 1] + v * lower[c + 1];
      least = Math.min(least, y - height);
    }
  }
  return least;
}
