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
  DEFAULT_GRAVITY,
  DEFAULT_MATERIAL,
  DEFAULT_MAX_FRAME_DT,
  DEFAULT_SUBSTEP_DT,
} from './types';
export type { ClothHandle, ClothSpec, Material, Vec3, WindSpec, WorldOptions } from './types';
export { createGrid } from './meshes/grid';
export type { GridMesh, GridOptions } from './meshes/grid';
