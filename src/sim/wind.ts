/**
 * The wind field: air velocity at any point and time. A pure function, shared by the CPU kernels
 * and mirrored in `common.wgsl` (`windAt`): keep the two in step.
 *
 * Gusts are a sum of three sines at unrelated frequencies (so the pattern never visibly repeats) of
 * the "gust phase" `t − (x · d) / c`: a gust reaches downwind points later, sweeping across the
 * cloth at the wind's own speed `c`. A smaller sideways swirl adds direction changes.
 */
import type { Vec3 } from '../types';

/** Gust frequencies, Hz, and their weights (summing to 1) and phases. */
export const GUSTS = [
  { frequency: 0.21, weight: 0.5, phase: 0 },
  { frequency: 0.53, weight: 0.3, phase: 1.3 },
  { frequency: 1.17, weight: 0.2, phase: 2.1 },
] as const;

/** Frequency of the sideways swirl, Hz. */
export const SWIRL_FREQUENCY = 0.37;

/** Strength of the sideways swirl, as a fraction of the wind speed times the gustiness. */
export const SWIRL_STRENGTH = 0.35;

/** Slowest speed a gust travels at, m/s (so gusts still move across in a light wind). */
export const MIN_GUST_SPEED = 0.5;

/** Writes the air velocity at point `(x, y, z)` and time `t` into `out`. */
export function windAt(
  velocity: Vec3,
  gustiness: number,
  x: number,
  y: number,
  z: number,
  t: number,
  out: [number, number, number],
): void {
  const [vx, vy, vz] = velocity;
  const speed = Math.hypot(vx, vy, vz);
  if (speed === 0) {
    out[0] = out[1] = out[2] = 0;
    return;
  }
  const dx = vx / speed;
  const dy = vy / speed;
  const dz = vz / speed;
  const phase = t - (x * dx + y * dy + z * dz) / Math.max(speed, MIN_GUST_SPEED);
  let gust = 0;
  for (const g of GUSTS) gust += g.weight * Math.sin(2 * Math.PI * g.frequency * phase + g.phase);
  const factor = 1 + gustiness * gust;
  // Sideways: horizontal and across the wind (or along x if the wind blows straight up or down).
  let sx = -dz;
  let sz = dx;
  const slen = Math.hypot(sx, sz);
  if (slen < 1e-6) {
    sx = 1;
    sz = 0;
  } else {
    sx /= slen;
    sz /= slen;
  }
  const swirl =
    speed * gustiness * SWIRL_STRENGTH * Math.sin(2 * Math.PI * SWIRL_FREQUENCY * phase + 0.7);
  out[0] = vx * factor + sx * swirl;
  out[1] = vy * factor;
  out[2] = vz * factor + sz * swirl;
}
