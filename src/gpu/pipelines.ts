import common from './shaders/common.wgsl?raw';
import output from './shaders/output.wgsl?raw';
import predict from './shaders/predict.wgsl?raw';
import velocities from './shaders/velocities.wgsl?raw';

/** Threads per workgroup in every kernel. 64 is a safe default on desktop and mobile GPUs. */
export const WORKGROUP_SIZE = 64;

/** How a kernel sees one binding. The first binding of every kernel is the `Params` uniform. */
export type BindingKind = 'params' | 'storage' | 'read-only-storage';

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
  predict: {
    label: 'predict',
    source: predict,
    bindings: ['params', 'storage', 'storage', 'storage'],
  },
  velocities: {
    label: 'velocities',
    source: velocities,
    bindings: ['params', 'read-only-storage', 'read-only-storage', 'storage'],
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

/** The full WGSL source of a kernel: generated constants, the shared header, then its own code. */
export function kernelSource(spec: KernelSpec): string {
  return `const WORKGROUP_SIZE: u32 = ${WORKGROUP_SIZE}u;\n${common}\n${spec.source}`;
}

/** Compiles one kernel. The `Params` uniform takes a dynamic offset (one slot per substep). */
export async function compileKernel(device: GPUDevice, spec: KernelSpec): Promise<Kernel> {
  const layout = device.createBindGroupLayout({
    label: `veil.${spec.label}`,
    entries: spec.bindings.map((kind, binding) => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer:
        kind === 'params'
          ? { type: 'uniform', hasDynamicOffset: true }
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
