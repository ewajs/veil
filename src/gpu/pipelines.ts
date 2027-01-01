import {
  SELF_BOUNDS_SIZE,
  SELF_CANDIDATES,
  SELF_GROUP_VERTICES,
  SELF_INTERIOR,
  SELF_LOOKAHEAD,
  SELF_MAX_CORRECTION,
  SELF_MIN_MARGIN,
  SELF_LANES,
  SELF_PER_LANE,
  SELF_PUSH_SLOTS,
  SELF_PUSH_UNITS,
  SELF_SEPARATION_SPEED,
  SELF_SORT_BLOCK,
} from '../sim/selfCollision';
import {
  UNTANGLE_AGE_UNIT,
  UNTANGLE_HOLD,
  UNTANGLE_MIN_CURVATURE,
  UNTANGLE_PATIENCE,
  UNTANGLE_PLANE_TOLERANCE,
  UNTANGLE_PRESSED,
  UNTANGLE_PRESSED_HOP,
  UNTANGLE_PRESSED_UP,
  UNTANGLE_SLIDE,
  UNTANGLE_STEP,
} from '../sim/untangle';
import { SLEEP_MOBILITY, SLEEP_RAMP, SLEEP_REACH } from '../sim/sleep';
import { GRAB_PATCH_TIME, HELD_SHARE } from '../model/grabPatch';
import { GUSTS, MIN_GUST_SPEED, SWIRL_FREQUENCY, SWIRL_STRENGTH } from '../sim/wind';
import { AIR_DENSITY, MAX_COLLIDERS } from '../types';
import aero from './shaders/aero.wgsl?raw';
import bend from './shaders/bend.wgsl?raw';
import closest from './shaders/closest.wgsl?raw';
import collide from './shaders/collide.wgsl?raw';
import common from './shaders/common.wgsl?raw';
import grabPatch from './shaders/grabPatch.wgsl?raw';
import movePins from './shaders/movePins.wgsl?raw';
import output from './shaders/output.wgsl?raw';
import predict from './shaders/predict.wgsl?raw';
import selfCandidates from './shaders/selfCandidates.wgsl?raw';
import selfCells from './shaders/selfCells.wgsl?raw';
import selfCollide from './shaders/selfCollide.wgsl?raw';
import selfGrid from './shaders/selfGrid.wgsl?raw';
import selfKeys from './shaders/selfKeys.wgsl?raw';
import selfSort from './shaders/selfSort.wgsl?raw';
import selfSortLocal from './shaders/selfSortLocal.wgsl?raw';
import stretch from './shaders/stretch.wgsl?raw';
import untangle from './shaders/untangle.wgsl?raw';
import velocities from './shaders/velocities.wgsl?raw';

/** Threads per workgroup in every kernel. 64 is a safe default on desktop and mobile GPUs. */
export const WORKGROUP_SIZE = 64;

/**
 * How a kernel sees one binding. The first binding of every kernel is the `Params` uniform; constraint
 * kernels take a `Range` uniform second, and the self-collision search kernels a `SelfStep` uniform.
 * All three take a dynamic offset. `uniform` is a plain uniform buffer (the colliders).
 */
export type BindingKind = 'params' | 'range' | 'step' | 'uniform' | 'storage' | 'read-only-storage';

/** A compute kernel: its WGSL source (without the shared header) and its bindings, in order. */
export interface KernelSpec {
  /** Used for GPU debug labels. */
  readonly label: string;
  /** The shader's own source; `common.wgsl` and the generated constants are prepended. */
  readonly source: string;
  /** Binding kinds, by binding number. */
  readonly bindings: readonly BindingKind[];
}

/** A compiled kernel. */
export interface Kernel {
  /** The kernel's description. */
  readonly spec: KernelSpec;
  /** The compute pipeline. */
  readonly pipeline: GPUComputePipeline;
  /** Layout of its only bind group, group 0. */
  readonly layout: GPUBindGroupLayout;
}

/** Every kernel the world runs. */
export const KERNELS = {
  aero: {
    label: 'aero',
    source: aero,
    bindings: [
      'params',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'storage',
    ],
  },
  predict: {
    label: 'predict',
    source: predict,
    bindings: [
      'params',
      'storage',
      'storage',
      'storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
    ],
  },
  movePins: {
    label: 'movePins',
    source: movePins,
    bindings: ['params', 'storage', 'read-only-storage'],
  },
  stretch: {
    label: 'stretch',
    source: stretch,
    bindings: [
      'params',
      'range',
      'storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
    ],
  },
  bend: {
    label: 'bend',
    source: bend,
    bindings: [
      'params',
      'range',
      'storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'storage',
    ],
  },
  collide: {
    label: 'collide',
    source: collide,
    bindings: [
      'params',
      'storage',
      'storage',
      'read-only-storage',
      'read-only-storage',
      'uniform',
      'storage',
      'read-only-storage',
      'storage',
    ],
  },
  grabPatch: {
    label: 'grabPatch',
    source: grabPatch,
    bindings: ['params', 'storage', 'read-only-storage', 'read-only-storage', 'storage'],
  },
  velocities: {
    label: 'velocities',
    source: velocities,
    bindings: [
      'params',
      'read-only-storage',
      'read-only-storage',
      'storage',
      'read-only-storage',
      'storage',
    ],
  },
  output: {
    label: 'output',
    source: output,
    bindings: [
      'params',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'storage',
      'storage',
    ],
  },
  selfKeys: {
    label: 'selfKeys',
    source: `${selfGrid}\n${selfKeys}`,
    bindings: [
      'params',
      'step',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'storage',
    ],
  },
  selfSort: {
    label: 'selfSort',
    source: `${selfGrid}\n${selfSort}`,
    bindings: ['params', 'step', 'storage'],
  },
  selfSortLocal: {
    label: 'selfSortLocal',
    source: `${selfGrid}\n${selfSortLocal}`,
    bindings: ['params', 'step', 'storage'],
  },
  selfCells: {
    label: 'selfCells',
    source: `${selfGrid}\n${selfCells}`,
    bindings: [
      'params',
      'step',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'storage',
    ],
  },
  selfCandidates: {
    label: 'selfCandidates',
    source: `${selfGrid}\n${closest}\n${selfCandidates}`,
    bindings: [
      'params',
      'step',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'storage',
    ],
  },
  untangle: {
    label: 'untangle',
    source: untangle,
    bindings: [
      'params',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'storage',
      'read-only-storage',
    ],
  },
  selfCollide: {
    label: 'selfCollide',
    source: `${closest}\n${selfCollide}`,
    bindings: [
      'params',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'storage',
    ],
  },
} as const satisfies Record<string, KernelSpec>;

/** Name of a kernel in {@link KERNELS}. */
export type KernelName = keyof typeof KERNELS;

/** A number as a WGSL `f32` literal. */
function f32(v: number): string {
  const s = String(v);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/**
 * Constants and functions generated from the TypeScript side, so the CPU and GPU share one source of
 * truth for them: the workgroup size, air density, the wind's gust table (src/sim/wind.ts), the
 * collider limit and the self-collision settings (src/sim/selfCollision.ts).
 */
function generatedHeader(): string {
  const gust = GUSTS.map(
    (g) => `${f32(g.weight)} * sin(TAU * ${f32(g.frequency)} * phase + ${f32(g.phase)})`,
  ).join(' + ');
  return [
    `const WORKGROUP_SIZE: u32 = ${WORKGROUP_SIZE}u;`,
    `const AIR_DENSITY: f32 = ${f32(AIR_DENSITY)};`,
    `const MIN_GUST_SPEED: f32 = ${f32(MIN_GUST_SPEED)};`,
    `const SWIRL_FREQUENCY: f32 = ${f32(SWIRL_FREQUENCY)};`,
    `const SWIRL_STRENGTH: f32 = ${f32(SWIRL_STRENGTH)};`,
    `const MAX_COLLIDERS: u32 = ${MAX_COLLIDERS}u;`,
    `const GRAB_PATCH_TIME: f32 = ${f32(GRAB_PATCH_TIME)};`,
    `const SELF_CANDIDATES: u32 = ${SELF_CANDIDATES}u;`,
    `const SELF_BOUNDS_SIZE: u32 = ${SELF_BOUNDS_SIZE}u;`,
    `const SELF_PER_LANE: u32 = ${SELF_PER_LANE}u;`,
    `const LANES: u32 = ${SELF_LANES}u;`,
    `const SELF_GROUP_VERTICES: u32 = ${SELF_GROUP_VERTICES}u;`,
    `const SELF_SORT_BLOCK: u32 = ${SELF_SORT_BLOCK}u;`,
    `const SELF_MIN_MARGIN: f32 = ${f32(SELF_MIN_MARGIN)};`,
    `const SELF_LOOKAHEAD: f32 = ${f32(SELF_LOOKAHEAD)};`,
    `const SELF_MAX_CORRECTION: f32 = ${f32(SELF_MAX_CORRECTION)};`,
    `const SELF_PUSH_SLOTS: u32 = ${SELF_PUSH_SLOTS}u;`,
    `const SELF_PUSH_UNITS: f32 = ${f32(SELF_PUSH_UNITS)};`,
    `const SELF_SEPARATION_SPEED: f32 = ${f32(SELF_SEPARATION_SPEED)};`,
    `const SELF_INTERIOR: f32 = ${f32(SELF_INTERIOR)};`,
    `const UNTANGLE_STEP: f32 = ${f32(UNTANGLE_STEP)};`,
    `const UNTANGLE_PATIENCE = ${UNTANGLE_PATIENCE}u;`,
    `const UNTANGLE_HOLD = ${UNTANGLE_HOLD}u;`,
    `const UNTANGLE_AGE_UNIT = ${UNTANGLE_AGE_UNIT}u;`,
    `const UNTANGLE_PRESSED: i32 = ${UNTANGLE_PRESSED};`,
    `const SLEEP_REACH: f32 = ${f32(SLEEP_REACH)};`,
    `const SLEEP_MOBILITY: f32 = ${f32(SLEEP_MOBILITY)};`,
    `const SLEEP_RAMP: i32 = ${SLEEP_RAMP};`,
    `const SLEEP_TANGLED_SLOT: u32 = 0u;`,
    `const SLEEP_ASLEEP_SLOT: u32 = 1u;`,
    `const UNTANGLE_PRESSED_HOP: i32 = ${UNTANGLE_PRESSED_HOP};`,
    `const UNTANGLE_PRESSED_UP: f32 = ${f32(UNTANGLE_PRESSED_UP)};`,
    `const HELD_SHARE: f32 = ${f32(HELD_SHARE)};`,
    `const UNTANGLE_SLIDE: f32 = ${f32(UNTANGLE_SLIDE)};`,
    `const UNTANGLE_MIN_CURVATURE: f32 = ${f32(UNTANGLE_MIN_CURVATURE)};`,
    `const UNTANGLE_PLANE_TOLERANCE: f32 = ${f32(UNTANGLE_PLANE_TOLERANCE)};`,
    `fn gustSum(phase: f32) -> f32 { return ${gust}; }`,
  ].join('\n');
}

/** The full WGSL source of a kernel: generated constants, the shared header, then its own code. */
export function kernelSource(spec: KernelSpec): string {
  return `${generatedHeader()}\n${common}\n${spec.source}`;
}

/** Compiles one kernel. The `Params` uniform takes a dynamic offset (one slot per substep). */
export async function compileKernel(device: GPUDevice, spec: KernelSpec): Promise<Kernel> {
  const layout = device.createBindGroupLayout({
    label: `veil.${spec.label}`,
    entries: spec.bindings.map((kind, binding) => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer:
        kind === 'params' || kind === 'range' || kind === 'step'
          ? { type: 'uniform', hasDynamicOffset: true }
          : kind === 'uniform'
            ? { type: 'uniform' }
            : { type: kind === 'storage' ? 'storage' : 'read-only-storage' },
    })),
  });
  const module = device.createShaderModule({
    label: `veil.${spec.label}`,
    code: kernelSource(spec),
  });
  const pipeline = await device.createComputePipelineAsync({
    label: `veil.${spec.label}`,
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module, entryPoint: 'main' },
  });
  return { spec, pipeline, layout };
}

/** Compiles every kernel in {@link KERNELS}. */
export async function compileKernels(device: GPUDevice): Promise<Record<KernelName, Kernel>> {
  const names = Object.keys(KERNELS) as KernelName[];
  const compiled = await Promise.all(names.map((n) => compileKernel(device, KERNELS[n])));
  return Object.fromEntries(names.map((n, i) => [n, compiled[i]])) as Record<KernelName, Kernel>;
}
