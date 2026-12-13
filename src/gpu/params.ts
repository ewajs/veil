import type { Vec3 } from '../types';

/** Size of `Params` in `common.wgsl`, bytes. */
export const PARAMS_SIZE = 48;

/** One substep's values for the `Params` uniform. */
export interface ParamsValues {
  /** Gravity, m/s². */
  readonly gravity: Vec3;
  /** Substep duration, seconds. */
  readonly dt: number;
  /** Vertices in the world, padding included. */
  readonly vertexCount: number;
  /** Triangles in the world. */
  readonly triangleCount: number;
  /** Simulated time at the start of the substep, seconds. */
  readonly time: number;
  /** Mean wind velocity, m/s. */
  readonly wind: Vec3;
  /** Wind gustiness, 0 to 1. */
  readonly gustiness: number;
}

/**
 * Writes one `Params` struct (see `common.wgsl`) at byte `offset` of `target`. Field offsets follow
 * WGSL's layout rules: a `vec3<f32>` is 16-byte aligned and the scalar after it fills its fourth slot.
 */
export function writeParams(target: ArrayBuffer, offset: number, v: ParamsValues): void {
  const f = new Float32Array(target, offset, PARAMS_SIZE / 4);
  const u = new Uint32Array(target, offset, PARAMS_SIZE / 4);
  f[0] = v.gravity[0];
  f[1] = v.gravity[1];
  f[2] = v.gravity[2];
  f[3] = v.dt;
  f[4] = v.wind[0];
  f[5] = v.wind[1];
  f[6] = v.wind[2];
  f[7] = v.gustiness;
  u[8] = v.vertexCount;
  u[9] = v.triangleCount;
  f[10] = v.time;
  f[11] = 0;
}
