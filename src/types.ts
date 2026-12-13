/** A 3D vector `[x, y, z]`, in meters (positions) or meters per second (velocities). */
export type Vec3 = readonly [number, number, number];

/**
 * What a fabric is made of, in physical units (SI). Every field is optional; missing fields take
 * the values in {@link DEFAULT_MATERIAL}.
 */
export interface Material {
  /** Areal density: mass per square meter of fabric, kg/m². Satin is about 0.1. */
  readonly density?: number;
  /**
   * How much the fabric stretches along the warp (the lengthwise threads), m/N: the inverse of its
   * membrane stiffness in that direction. 0 is unstretchable. Woven fabric is stiff along its
   * threads: about 1/2000 m/N.
   */
  readonly warpCompliance?: number;
  /** Same as {@link Material.warpCompliance}, along the weft (the crosswise threads), m/N. */
  readonly weftCompliance?: number;
  /**
   * How easily the weave's squares skew into diamonds (the fabric pulled on the bias), m/N. Woven
   * fabric gives easily here: about 1/20 m/N. Much softer than warp and weft.
   */
  readonly shearCompliance?: number;
  /**
   * How easily the fabric folds, 1/(N·m): the inverse of its bending stiffness. Satin and chiffon
   * fold easily (large values), cotton less, felt hardly.
   */
  readonly bendCompliance?: number;
  /**
   * Internal friction of the fabric, seconds: damping proportional to each constraint's stiffness
   * (Rayleigh damping), so fast in-plane jitter dies at once while slow swings live on. 0 for none.
   */
  readonly internalDamping?: number;
  /**
   * Plain velocity damping, 1/s: roughly the fraction of its speed every vertex loses per second,
   * applied implicitly so no value is unstable. It stands in for the friction between fibers that
   * the model doesn't simulate; air drag (from the wind model, also in still air) adds to it.
   */
  readonly damping?: number;
  /**
   * Aerodynamic drag coefficient: how hard moving air pushes a triangle along the flow, in
   * proportion to how squarely it faces the flow. About 1 for a flat sheet face-on.
   */
  readonly drag?: number;
  /**
   * Aerodynamic lift coefficient: how hard air flowing past a tilted triangle pushes it sideways,
   * across the flow. Lift is what makes a flag ripple instead of only streaming out.
   */
  readonly lift?: number;
  /**
   * Angle from the UV map's v axis to the warp, radians, turning towards +u. 0 puts the warp along v
   * (straight grain, as a sewing pattern's grainline); `Math.PI / 4` cuts the fabric on the bias.
   */
  readonly grainAngle?: number;
}

/** A cloth to simulate: a triangle mesh in its rest shape, and how it is held. */
export interface ClothSpec {
  /** Rest positions `[x0, y0, z0, x1, ...]` of a welded triangle mesh, meters. */
  readonly positions: Float32Array;
  /** Triangle vertex indices `[i0, j0, k0, i1, ...]`, counter-clockwise seen from the front. */
  readonly triangles: Uint32Array;
  /** Indices of vertices held in place (for example, where a strap rests on a hanger). */
  readonly pinned?: Uint32Array;
  /**
   * Texture coordinates that say which way the threads run: the warp along +v, the weft along +u
   * (turned by {@link Material.grainAngle}). Either two per vertex, or two per triangle corner
   * (`[u, v]` for corner `3t + k`) for meshes whose UVs jump at a seam. Only directions matter, not
   * the scale. Without them, each triangle's first edge stands in for the warp: give equal warp and
   * weft compliance then.
   */
  readonly uvs?: Float32Array;
  /**
   * Shape the fabric bends back towards: `'flat'` (default) for cloth cut flat, as nearly all of it
   * is; `'mesh'` to keep the rest mesh's folds, for a pleat or a molded shape.
   */
  readonly restBending?: 'flat' | 'mesh';
  /** The fabric. */
  readonly material?: Material;
}

/** The wind: air moving past the cloth. Nothing pushes the air back; it is not simulated. */
export interface WindSpec {
  /** Mean air velocity, m/s. A light breeze is 2–3 m/s; `[0, 0, 0]` is still air. */
  readonly velocity: Vec3;
  /**
   * How gusty, from 0 (steady) to 1 (the speed swings between none and twice the mean). Gusts travel
   * downwind across the cloth, so its parts don't all feel the same push at once. Default 0.
   */
  readonly gustiness?: number;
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

/** Density of air at sea level and 15 °C, kg/m³. */
export const AIR_DENSITY = 1.225;

/** Standard gravity, m/s², pointing down (−Y). */
export const DEFAULT_GRAVITY: Vec3 = [0, -9.81, 0];

/** Values used for any {@link Material} field left out. */
export const DEFAULT_MATERIAL: Required<Material> = {
  density: 0.1,
  warpCompliance: 1 / 2000,
  weftCompliance: 1 / 2000,
  shearCompliance: 1 / 20,
  bendCompliance: 1 / 5e-6,
  internalDamping: 0.0005,
  damping: 0.3,
  drag: 1,
  lift: 0.5,
  grainAngle: 0,
};
