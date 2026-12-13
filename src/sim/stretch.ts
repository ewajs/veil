/**
 * The three stretch constraints of a triangle and their gradients (Baraff and Witkin 1998, "Large
 * steps in cloth simulation", section 4.2, written as XPBD constraints). Used by the CPU stretch
 * kernel; `stretch.wgsl` holds the GPU twin.
 *
 * With rest data `[a, b, c, d]` (see `StretchRest`) and edges `e1 = x1 − x0`, `e2 = x2 − x0`, the
 * deformed warp and weft directions are `fw = a·e1 + c·e2` and `ff = b·e1 + d·e2`: both unit length
 * and perpendicular at rest.
 */

/** Which of a triangle's three stretch constraints. */
export enum StretchKind {
  /** `C = |fw| − 1`: stretched along the warp. */
  Warp = 0,
  /** `C = |ff| − 1`: stretched along the weft. */
  Weft = 1,
  /** `C = fw · ff`: the weave skewed (sheared). */
  Shear = 2,
}

/**
 * Evaluates one stretch constraint of triangle `(i0, i1, i2)` in `positions` (`stride` floats per
 * vertex) and writes its gradient with respect to the three vertices into `gradient` (nine floats).
 * Returns `NaN` when a direction has collapsed to zero length.
 */
export function stretchConstraint(
  positions: ArrayLike<number>,
  stride: number,
  i0: number,
  i1: number,
  i2: number,
  a: number,
  b: number,
  c: number,
  d: number,
  kind: StretchKind,
  gradient: Float64Array,
): number {
  const o0 = stride * i0;
  const o1 = stride * i1;
  const o2 = stride * i2;
  const e1x = positions[o1] - positions[o0];
  const e1y = positions[o1 + 1] - positions[o0 + 1];
  const e1z = positions[o1 + 2] - positions[o0 + 2];
  const e2x = positions[o2] - positions[o0];
  const e2y = positions[o2 + 1] - positions[o0 + 1];
  const e2z = positions[o2 + 2] - positions[o0 + 2];
  const fwx = a * e1x + c * e2x;
  const fwy = a * e1y + c * e2y;
  const fwz = a * e1z + c * e2z;
  const ffx = b * e1x + d * e2x;
  const ffy = b * e1y + d * e2y;
  const ffz = b * e1z + d * e2z;
  let C: number;
  // ∂C/∂x1 and ∂C/∂x2; ∂C/∂x0 is minus their sum (moving the whole triangle changes nothing).
  let g1x: number, g1y: number, g1z: number, g2x: number, g2y: number, g2z: number;
  if (kind === StretchKind.Shear) {
    C = fwx * ffx + fwy * ffy + fwz * ffz;
    g1x = a * ffx + b * fwx;
    g1y = a * ffy + b * fwy;
    g1z = a * ffz + b * fwz;
    g2x = c * ffx + d * fwx;
    g2y = c * ffy + d * fwy;
    g2z = c * ffz + d * fwz;
  } else {
    const warp = kind === StretchKind.Warp;
    const fx = warp ? fwx : ffx;
    const fy = warp ? fwy : ffy;
    const fz = warp ? fwz : ffz;
    const k1 = warp ? a : b;
    const k2 = warp ? c : d;
    const len = Math.hypot(fx, fy, fz);
    if (!(len > 1e-12)) return Number.NaN;
    C = len - 1;
    const nx = fx / len;
    const ny = fy / len;
    const nz = fz / len;
    g1x = k1 * nx;
    g1y = k1 * ny;
    g1z = k1 * nz;
    g2x = k2 * nx;
    g2y = k2 * ny;
    g2z = k2 * nz;
  }
  gradient[0] = -(g1x + g2x);
  gradient[1] = -(g1y + g2y);
  gradient[2] = -(g1z + g2z);
  gradient[3] = g1x;
  gradient[4] = g1y;
  gradient[5] = g1z;
  gradient[6] = g2x;
  gradient[7] = g2y;
  gradient[8] = g2z;
  return C;
}
