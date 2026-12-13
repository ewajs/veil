/**
 * The dihedral angle of a bending stencil and its gradient. Shared by the model build (rest angles)
 * and the CPU bending kernel; `bend.wgsl` holds the GPU twin.
 *
 * Stencil `[p0, p1, p2, p3]`: triangles A = (p0, p1, p2) and B = (p1, p0, p3) share the edge
 * p0 → p1. The angle is 0 when they lie flat, positive when the hinge folds one way and negative the
 * other, in (−π, π]. Gradient formulas: Bridson, Marino and Fedkiw 2003, "Simulation of clothing
 * with folds and wrinkles", section 4; they stay well-behaved when the hinge is flat.
 */

/** Reads vertex `i` of a position array with `stride` floats per vertex. */
function read(p: ArrayLike<number>, stride: number, i: number): [number, number, number] {
  return [p[stride * i], p[stride * i + 1], p[stride * i + 2]];
}

/** Scratch for {@link dihedralGradient}: four gradients of three floats. */
export type DihedralGradient = Float64Array;

/**
 * The dihedral angle of stencil `(p0, p1, p2, p3)` in `positions` (`stride` floats per vertex),
 * radians, and, when `gradient` is given, its gradient with respect to each of the four vertices
 * (written as `[g0x, g0y, g0z, g1x, …, g3z]`). Returns `NaN` for a degenerate stencil (a triangle
 * with no area or an edge of zero length).
 */
export function dihedralAngle(
  positions: ArrayLike<number>,
  stride: number,
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  gradient?: DihedralGradient,
): number {
  const x0 = read(positions, stride, p0);
  const x1 = read(positions, stride, p1);
  const x2 = read(positions, stride, p2);
  const x3 = read(positions, stride, p3);
  const ex = x1[0] - x0[0];
  const ey = x1[1] - x0[1];
  const ez = x1[2] - x0[2];
  const elen = Math.hypot(ex, ey, ez);
  // N1 = (x2 − x0) × (x2 − x1): triangle A's normal, length twice its area.
  const a0 = [x2[0] - x0[0], x2[1] - x0[1], x2[2] - x0[2]];
  const a1 = [x2[0] - x1[0], x2[1] - x1[1], x2[2] - x1[2]];
  const n1x = a0[1] * a1[2] - a0[2] * a1[1];
  const n1y = a0[2] * a1[0] - a0[0] * a1[2];
  const n1z = a0[0] * a1[1] - a0[1] * a1[0];
  // N2 = (x3 − x1) × (x3 − x0): triangle B's normal, on the same side as A's when flat.
  const b1 = [x3[0] - x1[0], x3[1] - x1[1], x3[2] - x1[2]];
  const b0 = [x3[0] - x0[0], x3[1] - x0[1], x3[2] - x0[2]];
  const n2x = b1[1] * b0[2] - b1[2] * b0[1];
  const n2y = b1[2] * b0[0] - b1[0] * b0[2];
  const n2z = b1[0] * b0[1] - b1[1] * b0[0];
  const n1sq = n1x * n1x + n1y * n1y + n1z * n1z;
  const n2sq = n2x * n2x + n2y * n2y + n2z * n2z;
  if (!(elen > 0) || !(n1sq > 0) || !(n2sq > 0)) return Number.NaN;

  // θ = atan2((N1 × N2) · ê, N1 · N2), with the normals' lengths cancelling out.
  const cx = n1y * n2z - n1z * n2y;
  const cy = n1z * n2x - n1x * n2z;
  const cz = n1x * n2y - n1y * n2x;
  const sin = (cx * ex + cy * ey + cz * ez) / elen;
  const cos = n1x * n2x + n1y * n2y + n1z * n2z;
  const theta = Math.atan2(sin, cos);

  if (gradient) {
    // u2 = |e| N1 / |N1|², u3 = |e| N2 / |N2|², and u0, u1 from the projections on the edge.
    const s1 = 1 / n1sq;
    const s2 = 1 / n2sq;
    const t20 = (a0[0] * ex + a0[1] * ey + a0[2] * ez) / elen; // (x2 − x0) · ê
    const t21 = (a1[0] * ex + a1[1] * ey + a1[2] * ez) / elen; // (x2 − x1) · ê
    const t30 = (b0[0] * ex + b0[1] * ey + b0[2] * ez) / elen; // (x3 − x0) · ê
    const t31 = (b1[0] * ex + b1[1] * ey + b1[2] * ez) / elen; // (x3 − x1) · ê
    const k2 = elen * s1;
    const k3 = elen * s2;
    const k0a = t21 * s1;
    const k0b = t31 * s2;
    const k1a = -t20 * s1;
    const k1b = -t30 * s2;
    // SIGN makes these the gradient of θ as defined above (checked against finite differences).
    gradient[0] = SIGN * (k0a * n1x + k0b * n2x);
    gradient[1] = SIGN * (k0a * n1y + k0b * n2y);
    gradient[2] = SIGN * (k0a * n1z + k0b * n2z);
    gradient[3] = SIGN * (k1a * n1x + k1b * n2x);
    gradient[4] = SIGN * (k1a * n1y + k1b * n2y);
    gradient[5] = SIGN * (k1a * n1z + k1b * n2z);
    gradient[6] = SIGN * k2 * n1x;
    gradient[7] = SIGN * k2 * n1y;
    gradient[8] = SIGN * k2 * n1z;
    gradient[9] = SIGN * k3 * n2x;
    gradient[10] = SIGN * k3 * n2y;
    gradient[11] = SIGN * k3 * n2z;
  }
  return theta;
}

/** Orientation of the gradient formulas relative to θ's sign convention. */
const SIGN = -1;
