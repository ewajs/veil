import type { Vec3 } from '../types';

/** Size of `Params` in `common.wgsl`, bytes. */
export const PARAMS_SIZE = 96;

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
  /** Fraction of the frame at the start of the substep. */
  readonly fraction0: number;
  /** Fraction of the frame at its end. */
  readonly fraction: number;
  /** World index of the grabbed vertex, or `NO_GRAB`. */
  readonly grabVertex: number;
  /** Where the grabbed vertex is at the end of the substep, meters. */
  readonly grabTarget: Vec3;
  /** Colliders in the colliders uniform. */
  readonly colliderCount: number;
  /** Vertices in the soft grab's patch, 0 for none. */
  readonly grabPatchCount: number;
  /** Whether this substep takes the patch's offsets (its first after `grab`). */
  readonly grabCapture: boolean;
  /**
   * How tangled the cloth near the hand may be to fall asleep, −1 if it must be awake (see
   * `sleepLimit`).
   */
  readonly sleepLimit: number;
  /** Whether stuck crossings slide down (see `UNTANGLE_SLIDE`). */
  readonly slides: boolean;
  /** Pins that move this frame (see `packMovingPins`). */
  readonly pinCount: number;
}

/** `grabVertex` when nothing is grabbed. */
export const NO_GRAB = 0xffffffff;

/**
 * Writes one `Params` struct (see `common.wgsl`) at byte `offset` of `target`. Field offsets follow
 * WGSL's layout rules: a `vec3<f32>` is 16-byte aligned and the scalar after it fills its fourth slot.
 */
export function writeParams(target: ArrayBuffer, offset: number, v: ParamsValues): void {
  const f = new Float32Array(target, offset, PARAMS_SIZE / 4);
  const u = new Uint32Array(target, offset, PARAMS_SIZE / 4);
  const i = new Int32Array(target, offset, PARAMS_SIZE / 4);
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
  f[11] = v.fraction0;
  f[12] = v.grabTarget[0];
  f[13] = v.grabTarget[1];
  f[14] = v.grabTarget[2];
  u[15] = v.grabVertex;
  f[16] = v.fraction;
  u[17] = v.colliderCount;
  u[18] = v.grabPatchCount;
  u[19] = v.grabCapture ? 1 : 0;
  u[20] = v.pinCount;
  i[21] = v.sleepLimit;
  u[22] = v.slides ? 1 : 0;
}
