/**
 * Rest data for the stretch constraints: one per triangle, in the fabric's own frame (warp, weft).
 * See the guide's "Woven fabric" chapter and the reference's solver page for the math.
 */

/** Per-triangle stretch rest data for one cloth. */
export interface StretchRest {
  /**
   * Inverse rest matrix per triangle, `[a, b, c, d]`, so that with edges `e1 = x1 − x0`,
   * `e2 = x2 − x0` the deformed warp and weft directions are `fw = a·e1 + c·e2` and
   * `ff = b·e1 + d·e2`. At rest both have length 1 and are perpendicular.
   */
  readonly invRest: Float32Array;
  /** Rest area per triangle, m². */
  readonly area: Float32Array;
}

type V3 = [number, number, number];

const sub = (p: ArrayLike<number>, i: number, j: number): V3 => [
  p[3 * i] - p[3 * j],
  p[3 * i + 1] - p[3 * j + 1],
  p[3 * i + 2] - p[3 * j + 2],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const normalize = (a: V3): V3 => {
  const len = Math.hypot(a[0], a[1], a[2]);
  return len > 0 ? scale(a, 1 / len) : [0, 0, 0];
};

/** The `[u, v]` of corner `k` (0, 1, 2) of triangle `t`, from per-vertex or per-corner UVs. */
function cornerUV(
  uvs: Float32Array,
  perCorner: boolean,
  triangles: Uint32Array,
  t: number,
  k: number,
): [number, number] {
  const i = perCorner ? 3 * t + k : triangles[3 * t + k];
  return [uvs[2 * i], uvs[2 * i + 1]];
}

/**
 * Builds each triangle's rest frame and inverse rest matrix.
 *
 * The warp direction is where the UV map's v grows across the triangle, turned by `grainAngle`
 * towards +u, laid in the triangle's plane; the weft is perpendicular to it, in the plane. Without
 * usable UVs the first edge stands in for the warp. Rest coordinates come from the real rest
 * positions, so the UVs' scale and skew don't matter, only their directions.
 *
 * @param uvs Two per vertex or two per triangle corner, or undefined.
 */
export function buildStretchRest(
  positions: Float32Array,
  triangles: Uint32Array,
  uvs: Float32Array | undefined,
  grainAngle: number,
): StretchRest {
  const count = triangles.length / 3;
  const vertexCount = positions.length / 3;
  const perCorner = uvs !== undefined && uvs.length !== 2 * vertexCount;
  if (uvs && uvs.length !== 2 * vertexCount && uvs.length !== 6 * count) {
    throw new Error('[veil] uvs must hold two values per vertex or per triangle corner');
  }
  const invRest = new Float32Array(4 * count);
  const area = new Float32Array(count);
  const cos = Math.cos(grainAngle);
  const sin = Math.sin(grainAngle);

  for (let t = 0; t < count; t++) {
    const i0 = triangles[3 * t];
    const i1 = triangles[3 * t + 1];
    const i2 = triangles[3 * t + 2];
    const e1 = sub(positions, i1, i0);
    const e2 = sub(positions, i2, i0);
    const n = cross(e1, e2);
    area[t] = Math.hypot(...n) / 2;
    const normal = normalize(n);

    // Directions of growing v and growing u on the surface, from the UVs.
    let along: V3 | null = null;
    let across: V3 | null = null;
    if (uvs) {
      const [u0, v0] = cornerUV(uvs, perCorner, triangles, t, 0);
      const [u1, v1] = cornerUV(uvs, perCorner, triangles, t, 1);
      const [u2, v2] = cornerUV(uvs, perCorner, triangles, t, 2);
      const du1 = u1 - u0;
      const dv1 = v1 - v0;
      const du2 = u2 - u0;
      const dv2 = v2 - v0;
      const det = du1 * dv2 - du2 * dv1;
      if (Math.abs(det) > 1e-12) {
        const dPdv = scale(add(scale(e2, du1), scale(e1, -du2)), 1 / det);
        const dPdu = scale(add(scale(e1, dv2), scale(e2, -dv1)), 1 / det);
        const a = normalize(add(dPdv, scale(normal, -dot(dPdv, normal))));
        // u's direction, made exactly perpendicular to v's within the plane, keeping its side.
        let b = normalize(cross(normal, a));
        if (dot(b, dPdu) < 0) b = scale(b, -1);
        if (dot(a, a) > 0) {
          along = a;
          across = b;
        }
      }
    }
    if (!along || !across) {
      along = normalize(e1);
      across = cross(normal, along);
    }
    const warp = add(scale(along, cos), scale(across, sin));
    const weft = add(scale(along, -sin), scale(across, cos));

    // Rest coordinates of the two edges in (warp, weft), and the inverse of [X1 X2].
    const x1 = dot(e1, warp);
    const y1 = dot(e1, weft);
    const x2 = dot(e2, warp);
    const y2 = dot(e2, weft);
    const det = x1 * y2 - x2 * y1;
    // Dm = [[x1, x2], [y1, y2]]; F = Ds · Dm⁻¹ with Dm⁻¹ = [[y2, −x2], [−y1, x1]] / det.
    invRest[4 * t] = y2 / det; // a
    invRest[4 * t + 1] = -x2 / det; // b
    invRest[4 * t + 2] = -y1 / det; // c
    invRest[4 * t + 3] = x1 / det; // d
  }
  return { invRest, area };
}
