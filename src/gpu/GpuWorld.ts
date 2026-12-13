import type { ClothRange, WorldLayout } from '../model/layout';
import type { SubstepPlan } from '../sim/schedule';
import type { ClothHandle, WorldOptions } from '../types';
import { WorldCore, type RangeMove } from '../world/WorldCore';
import { writeParams, PARAMS_SIZE } from './params';
import { compileKernels, WORKGROUP_SIZE, type Kernel, type KernelName } from './pipelines';

/** Options for {@link createWorld}. */
export interface GpuWorldOptions extends WorldOptions {
  /** The device to simulate on. Pass the renderer's device so its buffers can be used directly. */
  readonly device: GPUDevice;
}

/**
 * Where a renderer finds one cloth's latest positions and normals on the GPU: tightly packed
 * `float32x3` per vertex, starting at `byteOffset` (a multiple of 256) in each buffer. Copy them into
 * a mesh's vertex buffers with `copyBufferToBuffer`, or bind them directly. Valid until the next
 * `addCloth` or `removeCloth`, which reallocate the world's buffers.
 */
export interface ClothOutput {
  /** Packed positions, meters. Usage includes `STORAGE`, `VERTEX` and `COPY_SRC`. */
  readonly positions: GPUBuffer;
  /** Packed unit normals, same layout. */
  readonly normals: GPUBuffer;
  /** Byte offset of the cloth's first vertex in both buffers. */
  readonly byteOffset: number;
  /** Number of vertices; the cloth's range is `vertexCount * 12` bytes long. */
  readonly vertexCount: number;
}

/** What the last {@link GpuWorld.step} did, for diagnostics. */
export interface FrameStats {
  /** Substeps run. */
  readonly substeps: number;
  /** Compute dispatches encoded. At small mesh sizes their count, not their work, sets the cost. */
  readonly dispatches: number;
  /** CPU time spent encoding and submitting, milliseconds. */
  readonly encodeMs: number;
}

interface Buffers {
  readonly pos: GPUBuffer;
  readonly prev: GPUBuffer;
  readonly vel: GPUBuffer;
  readonly triangles: GPUBuffer;
  readonly vertexTriangleStart: GPUBuffer;
  readonly vertexTriangles: GPUBuffer;
  readonly outPositions: GPUBuffer;
  readonly outNormals: GPUBuffer;
}

interface Readback {
  pending: Promise<Float32Array> | null;
  latest: Float32Array | null;
}

/**
 * The real-time world: every cloth simulated on the GPU with WebGPU compute shaders.
 *
 * Each {@link GpuWorld.step} encodes all of a frame's substeps into one compute pass and submits it
 * on the device's queue, followed by an output pass that writes packed positions and normals for
 * rendering (see {@link GpuWorld.output}). The CPU only sees positions through an asynchronous
 * readback ({@link GpuWorld.readPositions}).
 */
export class GpuWorld extends WorldCore {
  readonly #device: GPUDevice;
  readonly #kernels: Record<KernelName, Kernel>;
  readonly #paramsStride: number;
  readonly #params: GPUBuffer;
  readonly #paramsData: ArrayBuffer;
  #buffers: Buffers | null = null;
  #bindGroups: Partial<Record<KernelName, GPUBindGroup>> = {};
  #readbacks = new Map<number, Readback>();
  #stats: FrameStats = { substeps: 0, dispatches: 0, encodeMs: 0 };
  #disposed = false;

  private constructor(options: GpuWorldOptions, kernels: Record<KernelName, Kernel>) {
    super(options);
    this.#device = options.device;
    this.#kernels = kernels;
    this.#paramsStride = Math.max(
      PARAMS_SIZE,
      options.device.limits.minUniformBufferOffsetAlignment,
    );
    const slots = this.maxSubsteps + 1;
    this.#paramsData = new ArrayBuffer(this.#paramsStride * slots);
    this.#params = options.device.createBuffer({
      label: 'veil.params',
      size: this.#paramsData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  /** Compiles the kernels and creates an empty world. Use {@link createWorld}. */
  static async create(options: GpuWorldOptions): Promise<GpuWorld> {
    const kernels = await compileKernels(options.device);
    return new GpuWorld(options, kernels);
  }

  /** What the last step did. */
  get stats(): FrameStats {
    return this.#stats;
  }

  /** Where the cloth's packed positions and normals are on the GPU (see {@link ClothOutput}). */
  output(cloth: ClothHandle): ClothOutput {
    const r = this.rangeOf(cloth);
    const b = this.#requireBuffers();
    return {
      positions: b.outPositions,
      normals: b.outNormals,
      byteOffset: 12 * r.vertexStart,
      vertexCount: r.vertexCount,
    };
  }

  /**
   * Reads the cloth's positions back to the CPU, `[x, y, z]` per vertex. Resolves a frame or two
   * later; calls made while a read is in flight share it.
   */
  readPositions(cloth: ClothHandle): Promise<Float32Array> {
    const rb = this.#readback(cloth);
    if (rb.pending) return rb.pending;
    const range = this.rangeOf(cloth);
    const b = this.#requireBuffers();
    const size = 16 * range.vertexCount;
    const staging = this.#device.createBuffer({
      label: 'veil.readback',
      size,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const encoder = this.#device.createCommandEncoder({ label: 'veil.readback' });
    encoder.copyBufferToBuffer(b.pos, 16 * range.vertexStart, staging, 0, size);
    this.#device.queue.submit([encoder.finish()]);
    rb.pending = staging
      .mapAsync(GPUMapMode.READ)
      .then(() => {
        const data = new Float32Array(staging.getMappedRange());
        const xyz = new Float32Array(3 * range.vertexCount);
        for (let v = 0; v < range.vertexCount; v++) {
          xyz[3 * v] = data[4 * v];
          xyz[3 * v + 1] = data[4 * v + 1];
          xyz[3 * v + 2] = data[4 * v + 2];
        }
        staging.unmap();
        rb.latest = xyz;
        return xyz;
      })
      .finally(() => {
        staging.destroy();
        rb.pending = null;
      });
    return rb.pending;
  }

  /**
   * The last positions read back to the CPU (a frame or two old), or `null` before the first read
   * lands. Each call also starts a new read if none is in flight, so polling it every frame keeps it
   * fresh. Good enough for picking.
   */
  latestPositions(cloth: ClothHandle): Float32Array | null {
    const rb = this.#readback(cloth);
    if (!rb.pending && !this.#disposed) void this.readPositions(cloth).catch(() => undefined);
    return rb.latest;
  }

  /** Frees the world's GPU buffers. The device is the caller's and stays alive. */
  dispose(): void {
    this.#disposed = true;
    this.#destroyBuffers(this.#buffers);
    this.#buffers = null;
    this.#params.destroy();
  }

  /** @inheritDoc */
  override removeCloth(cloth: ClothHandle): void {
    super.removeCloth(cloth);
    this.#readbacks.delete(cloth.id);
  }

  /** @inheritDoc */
  protected applyLayout(next: WorldLayout, moves: readonly RangeMove[]): void {
    const old = this.#buffers;
    this.#buffers = next.vertexCount > 0 ? this.#createBuffers(next) : null;
    this.#bindGroups = {};
    if (old && this.#buffers && moves.length > 0) {
      const encoder = this.#device.createCommandEncoder({ label: 'veil.relayout' });
      for (const { from, to } of moves) {
        const size = 16 * from.vertexCount;
        for (const key of ['pos', 'prev', 'vel'] as const) {
          encoder.copyBufferToBuffer(
            old[key],
            16 * from.vertexStart,
            this.#buffers[key],
            16 * to.vertexStart,
            size,
          );
        }
      }
      this.#device.queue.submit([encoder.finish()]);
    }
    this.#destroyBuffers(old);
    if (this.#buffers) this.#makeBindGroups();
  }

  /** @inheritDoc */
  protected resetRange(range: ClothRange): void {
    const b = this.#requireBuffers();
    const start = 4 * range.vertexStart;
    const rest = this.layout.restState.subarray(start, start + 4 * range.vertexCount);
    const queue = this.#device.queue;
    queue.writeBuffer(b.pos, 4 * start, rest);
    queue.writeBuffer(b.prev, 4 * start, rest);
    queue.writeBuffer(b.vel, 4 * start, new Float32Array(rest.length));
  }

  /** @inheritDoc */
  protected simulate(plan: SubstepPlan): void {
    const started = performance.now();
    const { vertexCount, triangleCount } = this.layout;
    for (let s = 0; s < plan.count; s++) {
      writeParams(this.#paramsData, s * this.#paramsStride, {
        gravity: this.options.gravity,
        dt: plan.dt,
        vertexCount,
        triangleCount,
        time: this.time + s * plan.dt,
      });
    }
    this.#device.queue.writeBuffer(
      this.#params,
      0,
      this.#paramsData,
      0,
      plan.count * this.#paramsStride,
    );

    const vertexGroups = Math.ceil(vertexCount / WORKGROUP_SIZE);
    let dispatches = 0;
    const encoder = this.#device.createCommandEncoder({ label: 'veil.step' });
    const pass = encoder.beginComputePass({ label: 'veil.substeps' });
    const run = (name: KernelName, offset: number, groups: number) => {
      pass.setPipeline(this.#kernels[name].pipeline);
      pass.setBindGroup(0, this.#bindGroups[name], [offset]);
      pass.dispatchWorkgroups(groups);
      dispatches++;
    };
    for (let s = 0; s < plan.count; s++) {
      const offset = s * this.#paramsStride;
      run('predict', offset, vertexGroups);
      run('velocities', offset, vertexGroups);
    }
    run('output', 0, vertexGroups);
    pass.end();
    this.#device.queue.submit([encoder.finish()]);
    this.#stats = { substeps: plan.count, dispatches, encodeMs: performance.now() - started };
  }

  #readback(cloth: ClothHandle): Readback {
    this.rangeOf(cloth); // throws on an unknown cloth
    let rb = this.#readbacks.get(cloth.id);
    if (!rb) {
      rb = { pending: null, latest: null };
      this.#readbacks.set(cloth.id, rb);
    }
    return rb;
  }

  #requireBuffers(): Buffers {
    if (!this.#buffers) throw new Error('[veil] the world has no cloths');
    return this.#buffers;
  }

  #createBuffers(layout: WorldLayout): Buffers {
    const make = (label: string, data: ArrayBufferView | number, usage: number) => {
      const size = typeof data === 'number' ? data : data.byteLength;
      const buffer = this.#device.createBuffer({
        label: `veil.${label}`,
        size: Math.max(4, Math.ceil(size / 4) * 4),
        usage,
        mappedAtCreation: typeof data !== 'number',
      });
      if (typeof data !== 'number') {
        const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        new Uint8Array(buffer.getMappedRange()).set(bytes);
        buffer.unmap();
      }
      return buffer;
    };
    // GPUBufferUsage is read here, not at module load, so node can import this module (CPU tests).
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const STATE_USAGE = storage | GPUBufferUsage.COPY_SRC;
    const OUTPUT_USAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_SRC;
    return {
      pos: make('pos', layout.restState, STATE_USAGE),
      prev: make('prev', layout.restState, STATE_USAGE),
      vel: make('vel', layout.restState.byteLength, STATE_USAGE),
      triangles: make('triangles', layout.triangles, storage),
      vertexTriangleStart: make('vertexTriangleStart', layout.vertexTriangleStart, storage),
      vertexTriangles: make('vertexTriangles', layout.vertexTriangles, storage),
      outPositions: make('outPositions', 12 * layout.vertexCount, OUTPUT_USAGE),
      outNormals: make('outNormals', 12 * layout.vertexCount, OUTPUT_USAGE),
    };
  }

  #makeBindGroups(): void {
    const b = this.#buffers!;
    const params: GPUBufferBinding = { buffer: this.#params, size: PARAMS_SIZE };
    const group = (name: KernelName, buffers: GPUBuffer[]) =>
      this.#device.createBindGroup({
        label: `veil.${name}`,
        layout: this.#kernels[name].layout,
        entries: [
          { binding: 0, resource: params },
          ...buffers.map((buffer, i) => ({ binding: i + 1, resource: { buffer } })),
        ],
      });
    this.#bindGroups = {
      predict: group('predict', [b.pos, b.prev, b.vel]),
      velocities: group('velocities', [b.pos, b.prev, b.vel]),
      output: group('output', [
        b.pos,
        b.triangles,
        b.vertexTriangleStart,
        b.vertexTriangles,
        b.outPositions,
        b.outNormals,
      ]),
    };
  }

  #destroyBuffers(buffers: Buffers | null): void {
    if (buffers) for (const buffer of Object.values(buffers) as GPUBuffer[]) buffer.destroy();
  }
}

/**
 * Creates a world that simulates on the GPU. Compiles every kernel up front, so the first
 * {@link GpuWorld.step} doesn't stall.
 *
 * @example
 * ```ts
 * const world = await createWorld({ device });
 * const cloth = world.addCloth({ positions, triangles, pinned });
 * // every frame:
 * world.step(frameDt);
 * const out = world.output(cloth); // copy out.positions / out.normals into the mesh
 * ```
 */
export function createWorld(options: GpuWorldOptions): Promise<GpuWorld> {
  return GpuWorld.create(options);
}
