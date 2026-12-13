/** A 3D vector `[x, y, z]`, in meters (positions) or meters per second (velocities). */
export type Vec3 = readonly [number, number, number];

/**
 * What a fabric is made of, in physical units (SI). Every field is optional; missing fields take
 * the values in {@link DEFAULT_MATERIAL}.
 */
export interface Material {
  /** Areal density: mass per square meter of fabric, kg/m². Satin is about 0.1. */
  readonly density?: number;
}

/** A cloth to simulate: a triangle mesh in its rest shape, and how it is held. */
export interface ClothSpec {
  /** Rest positions `[x0, y0, z0, x1, ...]` of a welded triangle mesh, meters. */
  readonly positions: Float32Array;
  /** Triangle vertex indices `[i0, j0, k0, i1, ...]`, counter-clockwise seen from the front. */
  readonly triangles: Uint32Array;
  /** Indices of vertices held in place (for example, where a strap rests on a hanger). */
  readonly pinned?: Uint32Array;
  /** The fabric. */
  readonly material?: Material;
}

/** Opaque handle to a cloth inside a world. */
export interface ClothHandle {
  /** Unique within its world. */
  readonly id: number;
}

/** Options shared by the GPU and CPU worlds. */
export interface WorldOptions {
  /**
   * Target duration of one substep, seconds. Each frame runs `ceil(frameDt / substepDt)` substeps
   * of equal length. Smaller is stiffer, smoother and slower. Default {@link DEFAULT_SUBSTEP_DT}.
   */
  readonly substepDt?: number;
  /**
   * Longest frame simulated, seconds. A slower frame (a hiccup, a hidden tab) simulates only this
   * much, so the cloth slows down instead of the page freezing. Default {@link DEFAULT_MAX_FRAME_DT}.
   */
  readonly maxFrameDt?: number;
  /** Gravity, m/s². Default `[0, -9.81, 0]`. */
  readonly gravity?: Vec3;
}

/** Default target substep: 1/600 s, ten substeps per frame at 60 Hz. */
export const DEFAULT_SUBSTEP_DT = 1 / 600;

/** Default longest simulated frame: 1/30 s. */
export const DEFAULT_MAX_FRAME_DT = 1 / 30;

/** Standard gravity, m/s², pointing down (−Y). */
export const DEFAULT_GRAVITY: Vec3 = [0, -9.81, 0];

/** Values used for any {@link Material} field left out. */
export const DEFAULT_MATERIAL: Required<Material> = {
  density: 0.1,
};
