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
   * Share of the wind a triangle feels when the air strikes its back, from 0 to 1. A triangle's
   * front is the side its corners run counter-clockwise from; for a garment, the outside. Air that
   * hits a closed garment's inside has already been slowed by the panel it came through, so the
   * inside catches less: about 0.2 for a skirt, a shirt or a slip. 1 (default) treats both sides
   * alike, right for a flag or a curtain.
   */
  readonly innerWind?: number;
  /**
   * Angle from the UV map's v axis to the warp, radians, turning towards +u. 0 puts the warp along v
   * (straight grain, as a sewing pattern's grainline); `Math.PI / 4` cuts the fabric on the bias.
   */
  readonly grainAngle?: number;
  /**
   * How far the cloth keeps from colliders, meters: about half the fabric's thickness plus a little,
   * so it rests on a body instead of sinking into it visually. Default 3 mm.
   */
  readonly thickness?: number;
  /**
   * Friction coefficient against colliders (Coulomb): the fabric slides once the tangential pull
   * exceeds this times the normal push. Combined with each collider's friction as their geometric
   * mean. Silk and satin slip (0.2), cotton holds (0.5), velvet grips (0.8).
   */
  readonly friction?: number;
}

/** A cloth to simulate: a triangle mesh in its rest shape, and how it is held. */
export interface ClothSpec {
  /** Rest positions `[x0, y0, z0, x1, ...]` of a welded triangle mesh, meters. */
  readonly positions: Float32Array;
  /** Triangle vertex indices `[i0, j0, k0, i1, ...]`, counter-clockwise seen from the front. */
  readonly triangles: Uint32Array;
  /**
   * Indices of vertices held in place (for example, where a strap rests on a hanger). Move them with
   * `updatePins`.
   */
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
   * is; `'mesh'` to keep the rest mesh's folds, for a pleat or a molded shape; or a mask, one byte per
   * vertex, to keep the rest mesh's shape only in the marked parts (a collar, a cuff, a hood's shell)
   * and bend back towards flat elsewhere. A hinge keeps its rest angle when both ends of its edge are
   * marked (non-zero).
   */
  readonly restBending?: 'flat' | 'mesh' | Uint8Array;
  /**
   * Bending stiffness multiplier per vertex, on top of the material's (1 = the material's own): over
   * 1 for structured parts (a collar interfaced to be 8 times stiffer), under 1 for softer ones. Each
   * hinge takes the mean of the two ends of its edge. Default: 1 everywhere.
   */
  readonly bendScale?: Float32Array;
  /** The fabric. */
  readonly material?: Material;
  /**
   * Long-range attachments: each vertex may not get farther from its nearest pinned vertex than it is
   * along the fabric at rest. They stop a hanging cloth from sagging and stretching near its pins,
   * which the solver alone can't fully prevent. `true` (default) ties tightly, right for fabric that
   * hangs along its threads; a number allows that fraction of extra length (0.1 = 10%), for fabric
   * meant to stretch as it hangs, such as a bias cut; `false` turns them off. No effect without
   * pinned vertices.
   */
  readonly attachments?: boolean | number;
  /**
   * Whether the cloth collides with itself (a fold can't pass through the layer under it, a skirt's
   * back can't go through its front) and with the world's other cloths that also do. Each vertex
   * keeps {@link Material.thickness} from every triangle that isn't next to it. Default `true`; turn
   * it off for a flag or any cloth that never folds onto itself, to save its cost.
   */
  readonly selfCollision?: boolean;
}

/** Shared by every collider. */
export interface ColliderBase {
  /**
   * Friction coefficient of the collider's surface. Combined with the cloth's
   * {@link Material.friction} as their geometric mean. Default 0.5.
   */
  readonly friction?: number;
}

/** An infinite plane: cloth stays on the side its normal points to (a floor, a table top). */
export interface PlaneCollider extends ColliderBase {
  /** Which shape this is. */
  readonly kind: 'plane';
  /** Any point on the plane, meters. */
  readonly point: Vec3;
  /** Which way is outside. Any length but zero. */
  readonly normal: Vec3;
}

/** A solid ball. */
export interface SphereCollider extends ColliderBase {
  /** Which shape this is. */
  readonly kind: 'sphere';
  /** Center, meters. */
  readonly center: Vec3;
  /** Radius, meters. */
  readonly radius: number;
}

/** A solid capsule: every point within `radius` of the segment from `a` to `b` (an arm, a rail). */
export interface CapsuleCollider extends ColliderBase {
  /** Which shape this is. */
  readonly kind: 'capsule';
  /** One end of the axis, meters. */
  readonly a: Vec3;
  /** The other end of the axis, meters. */
  readonly b: Vec3;
  /** Radius, meters. */
  readonly radius: number;
  /**
   * How far the capsule has turned about its own axis, radians, right-handed about `a` → `b` (a neck
   * that turns, a rolling pin). Default 0. Only its change from one `updateCollider` to the next
   * counts: friction drags the cloth around with the surface. Keep it continuous (past 2π, don't start
   * again at 0) and keep passing it, or the capsule spins back. Leave out what moving `a` and `b`
   * already turns: the smallest rotation that takes the axis from its old direction to the new one.
   */
  readonly spin?: number;
}

/**
 * A solid shape the cloth can't pass through. Move it between frames with `updateCollider`: the
 * cloth sees it move smoothly through the frame's substeps, and friction drags the cloth along. A
 * capsule's turn about its own axis moves neither end, so it has its own field, `spin`; a ball that
 * spins rubs the cloth as if it were still (a capsule with its ends close together does it).
 */
export type ColliderSpec = PlaneCollider | SphereCollider | CapsuleCollider;

/** Opaque handle to a collider inside a world (a different shape from a cloth's, so they can't mix). */
export interface ColliderHandle {
  /** Unique within its world. */
  readonly colliderId: number;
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

/** How a grab holds the cloth (see `grab`). */
export interface GrabOptions {
  /**
   * Radius of the patch held around the grabbed vertex, meters along the fabric. 0 (the default)
   * holds the one vertex, which pulls the cloth into a sharp tent; about 0.03 holds a patch the
   * size of a pinch, the vertices near the grabbed one following the hand where they sat relative
   * to it, firmly at the center and softly towards the edge. At most `GRAB_PATCH_MAX` vertices,
   * the nearest.
   */
  readonly radius?: number;
}

/** Options shared by the GPU and CPU worlds. */
export interface WorldOptions {
  /**
   * Target duration of one substep, seconds. Each frame runs `ceil(frameDt / substepDt)` substeps
   * of equal length. Smaller is stiffer, smoother and slower. When the GPU can't keep up, frames
   * longer than 1/60 s take fewer and the cloth slows down a little. Default {@link DEFAULT_SUBSTEP_DT}.
   */
  readonly substepDt?: number;
  /**
   * Longest frame simulated, seconds. A slower frame (a hiccup, a hidden tab) simulates only this
   * much, so the cloth slows down instead of the page freezing. Default {@link DEFAULT_MAX_FRAME_DT}.
   */
  readonly maxFrameDt?: number;
  /** Gravity, m/s². Default `[0, -9.81, 0]`. */
  readonly gravity?: Vec3;
  /**
   * Bending passes per substep. One pass per substep can only carry a bending moment along a few
   * hinges, so stiff fabrics (denim, a collar) on fine meshes come out softer than asked; each extra
   * pass makes them stiffer, at the cost of the bending passes only. Default
   * {@link DEFAULT_BEND_ITERATIONS}.
   */
  readonly bendIterations?: number;
  /**
   * Untangling: where self-collision finds layers already crossed (an edge through a triangle),
   * their vertices are pushed to shorten the line where the layers cut each other, until they come
   * apart, instead of being held on the side they went to. It rests where cloth lies in a heap on a
   * plane or is bunched in a grab, where there is no room to come apart and it would only shake the
   * cloth. Only with self-collision. Default on.
   */
  readonly untangle?: boolean;
}

/** Default bending passes per substep. */
export const DEFAULT_BEND_ITERATIONS = 1;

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
  innerWind: 1,
  grainAngle: 0,
  thickness: 0.003,
  friction: 0.4,
};

/** Friction of a collider that doesn't say. */
export const DEFAULT_COLLIDER_FRICTION = 0.5;

/**
 * Most colliders a world can hold at once. A body built from capsules takes many: Cloth's legs form
 * is 31 capsules and a floor. 64 colliders fill 5 KiB of a uniform buffer (WebGPU guarantees 64 KiB).
 */
export const MAX_COLLIDERS = 64;
