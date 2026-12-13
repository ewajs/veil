/**
 * Veil: real-time cloth simulation for the web, XPBD on WebGPU.
 *
 * Start with {@link createWorld} (GPU, real time) or {@link createCpuWorld} (the CPU reference, for
 * tests and anywhere without WebGPU).
 *
 * @packageDocumentation
 */
export { createWorld, GpuWorld } from './gpu/GpuWorld';
export type { ClothOutput, FrameStats, GpuWorldOptions } from './gpu/GpuWorld';
export { createCpuWorld, CpuWorld } from './cpu/CpuWorld';
export { setDebug } from './log';
export { planSubsteps } from './sim/schedule';
export type { SubstepPlan } from './sim/schedule';
export {
  AIR_DENSITY,
  DEFAULT_BEND_ITERATIONS,
  DEFAULT_COLLIDER_FRICTION,
  DEFAULT_GRAVITY,
  DEFAULT_MATERIAL,
  DEFAULT_MAX_FRAME_DT,
  DEFAULT_SUBSTEP_DT,
  MAX_COLLIDERS,
} from './types';
export type {
  CapsuleCollider,
  ClothHandle,
  ClothSpec,
  ColliderBase,
  ColliderHandle,
  ColliderSpec,
  GrabOptions,
  Material,
  PlaneCollider,
  SphereCollider,
  Vec3,
  WindSpec,
  WorldOptions,
} from './types';
export { GRAB_PATCH_MAX } from './model/grabPatch';
export { createGrid } from './meshes/grid';
export type { GridMesh, GridOptions } from './meshes/grid';
