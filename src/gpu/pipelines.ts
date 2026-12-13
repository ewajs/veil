import { GUSTS, MIN_GUST_SPEED, SWIRL_FREQUENCY, SWIRL_STRENGTH } from '../sim/wind';
import { AIR_DENSITY, MAX_COLLIDERS } from '../types';
import aero from './shaders/aero.wgsl?raw';
import bend from './shaders/bend.wgsl?raw';
import collide from './shaders/collide.wgsl?raw';
import common from './shaders/common.wgsl?raw';
import output from './shaders/output.wgsl?raw';
import predict from './shaders/predict.wgsl?raw';
import stretch from './shaders/stretch.wgsl?raw';
import velocities from './shaders/velocities.wgsl?raw';

/** Threads per workgroup in every kernel. 64 is a safe default on desktop and mobile GPUs. */
export const WORKGROUP_SIZE = 64;

/**
 * How a kernel sees one binding. The first binding of every kernel is the `Params` uniform; constraint
 * kernels take a `Range` uniform second. Both take a dynamic offset. `uniform` is a plain uniform
 * buffer (the colliders).
 */
export type BindingKind = 'params' | 'range' | 'uniform' | 'storage' | 'read-only-storage';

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
      'read-only-storage',
      'read-only-storage',
      'read-only-storage',
      'uniform',
    ],
  },
  velocities: {
    label: 'velocities',
    source: velocities,
    bindings: ['params', 'read-only-storage', 'read-only-storage', 'storage', 'read-only-storage'],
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
 * truth for them: the workgroup size, air density, the wind's gust table (src/sim/wind.ts) and the
 * collider limit.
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
        kind === 'params' || kind === 'range'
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
