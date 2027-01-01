import { GRAB_PATCH_MAX, type GrabPatch } from '../model/grabPatch';
import type { ClothRange, WorldLayout } from '../model/layout';
import { PIN_FLOATS } from '../sim/pins';
import { affordableSubsteps, type SubstepPlan } from '../sim/schedule';
import { AWAKE, SLEEP_SLOTS } from '../sim/sleep';
import type { ClothHandle, WorldOptions } from '../types';
import { WorldCore, type RangeMove } from '../world/WorldCore';
import { COLLIDER_FLOATS } from '../sim/colliders';
import {
  SELF_BOUNDS_SIZE,
  SELF_CANDIDATES,
  SELF_GROUP_VERTICES,
  SELF_PUSH_SLOTS,
  SELF_REFRESH_SUBSTEPS,
  SELF_SORT_BLOCK,
  type SelfGrid,
} from '../sim/selfCollision';
import { MAX_COLLIDERS } from '../types';
import { NO_GRAB, writeParams, PARAMS_SIZE } from './params';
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

/**
 * Switches for measurements in the browser harness, not part of the public API. With
 * `oneDispatchPerKind`, every stretch constraint is solved in a single dispatch, and every bend
 * constraint in another, instead of one dispatch per color: neighbors then race and the result is
 * wrong, but the timing shows the most that a solver needing fewer dispatches (Jacobi) could save.
 */
export const EXPERIMENTS = { oneDispatchPerKind: false };

/** Size of `Range` in `common.wgsl`, bytes. */
const RANGE_SIZE = 16;

/** Size of `SelfStep` in `selfGrid.wgsl`, bytes. */
const SELF_STEP_SIZE = 32;

/**
 * One pass of the bitonic sort of the self-collision grid: `local` sorts or merges inside each
 * block in workgroup memory, `global` is one compare distance across blocks. `slot` is its
 * `SelfStep` in the steps buffer.
 */
interface SortPass {
  readonly kind: 'local' | 'global';
  readonly slot: number;
}

/**
 * The bitonic sort's passes for `n` elements (a power of two, at least one block), and their `(k, j)`
 * values: one local pass sorts every block, then each larger run size k takes a global pass per
 * compare distance j of a block or more, and one local pass for the rest.
 */
function sortPasses(n: number): { passes: SortPass[]; steps: [number, number][] } {
  const passes: SortPass[] = [{ kind: 'local', slot: 0 }];
  const steps: [number, number][] = [[0, 0]];
  for (let k = 2 * SELF_SORT_BLOCK; k <= n; k *= 2) {
    for (let j = k / 2; j >= SELF_SORT_BLOCK; j /= 2) {
      passes.push({ kind: 'global', slot: steps.length });
      steps.push([k, j]);
    }
    passes.push({ kind: 'local', slot: steps.length });
    steps.push([k, SELF_SORT_BLOCK / 2]);
  }
  return { passes, steps };
}

/** `data`, or 16 zero bytes if it is empty (WebGPU bindings can't be empty). */
function nonEmpty<T extends Float32Array | Uint32Array>(data: T): T | Uint32Array {
  return data.length > 0 ? data : new Uint32Array(4);
}

/** What the last {@link GpuWorld.step} did, for diagnostics. */
export interface FrameStats {
  /** Substeps run. */
  readonly substeps: number;
  /** Compute dispatches encoded. At small mesh sizes their count, not their work, sets the cost. */
  readonly dispatches: number;
  /** CPU time spent encoding and submitting, milliseconds. */
  readonly encodeMs: number;
  /**
   * GPU time of a recent frame's compute pass (every substep and the output), milliseconds, from
   * timestamp queries: from the pass's start to its end on the GPU. It lags a frame or two. Null
   * when the device lacks the `timestamp-query` feature (request it when creating the device) or
   * before the first measurement. Browsers round timestamps (Chrome to 0.1 ms, unless its WebGPU
   * developer features are on). Consecutive frames can overlap on the GPU, so it can exceed the
   * time per frame a clock measures over many frames: read it as how long the solver keeps the GPU,
   * not as a share of the frame budget.
   */
  readonly gpuMs: number | null;
}

/** Timestamp queries around each frame's compute pass, read back without stalling. */
interface Timer {
  readonly querySet: GPUQuerySet;
  /** Where the two timestamps are resolved each timed frame. */
  readonly resolve: GPUBuffer;
  /** Readback buffers not waiting on a map: a frame is timed only when one is free. */
  readonly free: GPUBuffer[];
  /** Every readback buffer, to destroy them. */
  readonly all: readonly GPUBuffer[];
}

/**
 * How much the estimate of a substep's GPU time may rise per timed frame. It falls at once: a pass
 * can take longer than its work (frames overlap, the GPU slows its clock when idle), never less.
 */
const SUBSTEP_MS_RISE = 1.05;

/** Readback buffers for the timer: frames in flight that can be timed at once. */
const TIMER_READBACKS = 3;

interface Buffers {
  readonly pos: GPUBuffer;
  readonly prev: GPUBuffer;
  readonly vel: GPUBuffer;
  readonly triangles: GPUBuffer;
  readonly vertexTriangleStart: GPUBuffer;
  readonly vertexTriangles: GPUBuffer;
  readonly outPositions: GPUBuffer;
  readonly outNormals: GPUBuffer;
  readonly force: GPUBuffer;
  readonly vertexParams: GPUBuffer;
  readonly vertexAnchor: GPUBuffer;
  readonly clothParams: GPUBuffer;
  readonly stretchIndices: GPUBuffer;
  readonly stretchRest: GPUBuffer;
  readonly stretchCompliance: GPUBuffer;
  readonly bendIndices: GPUBuffer;
  readonly bendRest: GPUBuffer;
  readonly bendCompliance: GPUBuffer;
  /** Each hinge's XPBD multiplier over a substep's bending passes. */
  readonly bendLambda: GPUBuffer;
  /** One `Range` per color run, stretch colors first, then bending. */
  readonly ranges: GPUBuffer;
  /** Rest positions, for the self-collision search (which skips pairs touching at rest). */
  readonly restState: GPUBuffer;
  /** Per vertex: its cloth plus one if it self-collides, else 0. */
  readonly selfCloth: GPUBuffer;
  readonly restTangled: GPUBuffer;
  /** Per triangle: which of its edges are on the boundary. */
  readonly triangleBoundary: GPUBuffer;
  /** The sorted (key, triangle) pairs, each hash bucket's start, each one's end, the triangles' bounds. */
  readonly grid: GPUBuffer;
  /** Per vertex: a count, then up to `SELF_CANDIDATES` triangles. */
  readonly candidates: GPUBuffer;
  /** Per vertex: this substep's untangling move, marked where there is one. */
  readonly selfDelta: GPUBuffer;
  /** Per vertex: the sums of its self-contacts' pushes, `SELF_PUSH_SLOTS` whole numbers. */
  readonly selfPush: GPUBuffer;
  /** `SelfStep` uniforms: the sort passes, then one per candidate search of a frame. */
  readonly selfSteps: GPUBuffer;
  /** A soft grab's patch: per vertex, its world index (bitcast) and how firmly it is held. */
  readonly grabPatch: GPUBuffer;
  /** The patch's offsets from the grabbed vertex, taken on the grab's first substep. */
  readonly grabOffsets: GPUBuffer;
  /** The pins that move this frame (see `packMovingPins`). */
  readonly pins: GPUBuffer;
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
  readonly #colliders: GPUBuffer;
  #buffers: Buffers | null = null;
  #sort: SortPass[] = [];
  #selfStepsData = new ArrayBuffer(0);
  #bindGroups: Partial<Record<KernelName, GPUBindGroup>> = {};
  #readbacks = new Map<number, Readback>();
  #stats: FrameStats = { substeps: 0, dispatches: 0, encodeMs: 0, gpuMs: null };
  #timer: Timer | null = null;
  #gpuMs: number | null = null;
  /** GPU time of one substep, ms, once measured (see {@link SUBSTEP_MS_RISE}). */
  #substepMs: number | null = null;
  /** When the queue last said a frame was done (see `#timeByQueue`), `performance.now()` time. */
  #queueDoneAt = 0;
  #disposed = false;
  /** The grab patch last written to `grabPatch`, so it is uploaded once per grab. */
  #uploadedPatch: GrabPatch | null = null;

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
    this.#colliders = options.device.createBuffer({
      label: 'veil.colliders',
      size: 4 * COLLIDER_FLOATS * MAX_COLLIDERS,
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
    this.#colliders.destroy();
    if (this.#timer) {
      this.#timer.querySet.destroy();
      this.#timer.resolve.destroy();
      for (const b of this.#timer.all) b.destroy();
    }
  }

  /** @inheritDoc */
  override removeCloth(cloth: ClothHandle): void {
    super.removeCloth(cloth);
    this.#readbacks.delete(cloth.id);
  }

  /** @inheritDoc */
  protected applyLayout(next: WorldLayout, moves: readonly RangeMove[]): void {
    const old = this.#buffers;
    this.#prepareSelfSteps(next);
    this.#buffers = next.vertexCount > 0 ? this.#createBuffers(next) : null;
    this.#uploadedPatch = null;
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
    const zeros = new Float32Array(rest.length);
    queue.writeBuffer(b.vel, 4 * start, zeros);
    // Pushes of an untangling under way.
    queue.writeBuffer(b.selfDelta, 4 * start, zeros);
  }

  /** @inheritDoc */
  protected simulate(plan: SubstepPlan): void {
    const started = performance.now();
    const { vertexCount, triangleCount, stretch, bend } = this.layout;
    const pins = this.movingPins();
    const pinCount = pins.length / PIN_FLOATS;
    if (pinCount > 0) this.#device.queue.writeBuffer(this.#requireBuffers().pins, 0, pins);
    for (let s = 0; s < plan.count; s++) {
      const grab = this.substepGrab(s, plan);
      writeParams(this.#paramsData, s * this.#paramsStride, {
        gravity: this.options.gravity,
        dt: plan.dt,
        vertexCount,
        triangleCount,
        time: this.time + s * plan.dt,
        wind: this.wind.velocity,
        gustiness: this.wind.gustiness,
        fraction0: s / plan.count,
        fraction: (s + 1) / plan.count,
        grabVertex: grab?.vertex ?? NO_GRAB,
        grabTarget: grab?.target ?? [0, 0, 0],
        colliderCount: this.colliderCount,
        grabPatchCount: grab?.patch?.vertices.length ?? 0,
        grabCapture: grab?.capture ?? false,
        sleepLimit: grab?.sleepLimit ?? AWAKE,
        slides: this.substepSlides(s, plan),
        pinCount,
      });
    }
    if (this.colliderCount > 0) {
      this.#device.queue.writeBuffer(this.#colliders, 0, this.colliderData());
    }
    const patch = this.substepGrab(0, plan)?.patch ?? null;
    if (patch && patch !== this.#uploadedPatch) {
      const data = new Float32Array(4 * patch.vertices.length);
      const bits = new Uint32Array(data.buffer);
      patch.vertices.forEach((v, k) => {
        bits[4 * k] = v;
        data[4 * k + 1] = patch.falloff[k];
      });
      this.#device.queue.writeBuffer(this.#requireBuffers().grabPatch, 0, data);
    }
    this.#uploadedPatch = patch;
    this.#device.queue.writeBuffer(
      this.#params,
      0,
      this.#paramsData,
      0,
      plan.count * this.#paramsStride,
    );
    const self = this.layout.selfGrid;
    const searchSlot = (s: number) => this.#sort.length + s / SELF_REFRESH_SUBSTEPS;
    if (self.enabled) {
      // One SelfStep per candidate search of this frame, after the sort passes' fixed ones.
      for (let s = 0; s < plan.count; s += SELF_REFRESH_SUBSTEPS) {
        const horizon = Math.min(SELF_REFRESH_SUBSTEPS, plan.count - s) * plan.dt;
        this.#writeSelfStep(self, searchSlot(s), 0, 0, horizon);
      }
      const from = this.#sort.length * this.#paramsStride;
      const searches = Math.ceil(plan.count / SELF_REFRESH_SUBSTEPS);
      this.#device.queue.writeBuffer(
        this.#requireBuffers().selfSteps,
        from,
        this.#selfStepsData,
        from,
        searches * this.#paramsStride,
      );
    }

    const groups = (n: number) => Math.ceil(n / WORKGROUP_SIZE);
    let dispatches = 0;
    const encoder = this.#device.createCommandEncoder({ label: 'veil.step' });
    const timer = this.#startTimer();
    const readback = timer?.free.pop();
    const pass = encoder.beginComputePass({
      label: 'veil.substeps',
      ...(timer && readback
        ? {
            timestampWrites: {
              querySet: timer.querySet,
              beginningOfPassWriteIndex: 0,
              endOfPassWriteIndex: 1,
            },
          }
        : {}),
    });
    const run = (
      name: KernelName,
      offsets: number[],
      count: number,
      workgroups = groups(count),
    ) => {
      if (count === 0) return;
      pass.setPipeline(this.#kernels[name].pipeline);
      pass.setBindGroup(0, this.#bindGroups[name], offsets);
      pass.dispatchWorkgroups(workgroups);
      dispatches++;
    };
    const stride = this.#paramsStride;
    // Self-collision candidate search: hash, sort, mark the buckets, find each vertex's triangles.
    const search = (offset: number, s: number) => {
      const step = searchSlot(s) * stride;
      const n = self.sortedCount;
      run('selfKeys', [offset, step], n);
      for (const p of this.#sort) {
        if (p.kind === 'local')
          run('selfSortLocal', [offset, p.slot * stride], n, n / SELF_SORT_BLOCK);
        else run('selfSort', [offset, p.slot * stride], n);
      }
      run('selfCells', [offset, step], n);
      run(
        'selfCandidates',
        [offset, step],
        vertexCount,
        Math.ceil(vertexCount / SELF_GROUP_VERTICES),
      );
    };
    const stretchColors = stretch.colorStart.length - 1;
    const bendColors = bend.colorStart.length - 1;
    for (let s = 0; s < plan.count; s++) {
      const offset = s * stride;
      if (self.enabled && s % SELF_REFRESH_SUBSTEPS === 0) search(offset, s);
      run('aero', [offset], triangleCount);
      run('predict', [offset], vertexCount);
      run('movePins', [offset], pinCount);
      if (EXPERIMENTS.oneDispatchPerKind) {
        // The two whole-set ranges sit after the color runs (see #rangesData).
        run('stretch', [offset, (stretchColors + 2 * bendColors) * stride], stretch.count);
        run('bend', [offset, (stretchColors + 2 * bendColors + 1) * stride], bend.count);
        if (self.enabled) {
          if (this.options.untangle) run('untangle', [offset], vertexCount);
          run('selfCollide', [offset], vertexCount);
        }
        if (patch) run('grabPatch', [offset], patch.vertices.length);
        run('collide', [offset], vertexCount);
        run('velocities', [offset], vertexCount);
        continue;
      }
      for (let c = 0; c < stretchColors; c++) {
        const count = stretch.colorStart[c + 1] - stretch.colorStart[c];
        run('stretch', [offset, c * this.#paramsStride], count);
      }
      for (let i = 0; i < this.options.bendIterations; i++) {
        // First pass: the runs that zero each hinge's λ; later passes: the ones that keep it.
        const base = stretchColors + (i === 0 ? 0 : bendColors);
        for (let c = 0; c < bendColors; c++) {
          const count = bend.colorStart[c + 1] - bend.colorStart[c];
          run('bend', [offset, (base + c) * this.#paramsStride], count);
        }
      }
      if (self.enabled) {
        if (this.options.untangle) run('untangle', [offset], vertexCount);
        run('selfCollide', [offset], vertexCount);
      }
      if (patch) run('grabPatch', [offset], patch.vertices.length);
      run('collide', [offset], vertexCount);
      run('velocities', [offset], vertexCount);
    }
    run('output', [0], vertexCount);
    pass.end();
    if (timer && readback) {
      encoder.resolveQuerySet(timer.querySet, 0, 2, timer.resolve, 0);
      encoder.copyBufferToBuffer(timer.resolve, 0, readback, 0, 16);
    }
    this.#device.queue.submit([encoder.finish()]);
    if (timer && readback) this.#readTimer(timer, readback, plan.count);
    else if (!timer) this.#timeByQueue(plan.count);
    this.#stats = {
      substeps: plan.count,
      dispatches,
      encodeMs: performance.now() - started,
      gpuMs: this.#gpuMs,
    };
  }

  /** What the GPU can afford, from the substeps timed so far; no limit before the first. */
  protected substepLimit(frameDt: number): number {
    if (this.#substepMs === null || !(this.#substepMs > 0)) return Infinity;
    return affordableSubsteps(frameDt, this.options.substepDt, this.#substepMs);
  }

  /** @inheritDoc */
  protected setInverseMass(vertex: number, invMass: number): void {
    const b = this.#buffers;
    if (b) this.#device.queue.writeBuffer(b.pos, 16 * vertex + 12, new Float32Array([invMass]));
  }

  /** The timer, made on first use, or null without the `timestamp-query` feature. */
  #startTimer(): Timer | null {
    if (this.#timer || !this.#device.features.has('timestamp-query')) return this.#timer;
    const all = Array.from({ length: TIMER_READBACKS }, (_, i) =>
      this.#device.createBuffer({
        label: `veil.timerReadback${i}`,
        size: 16,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      }),
    );
    this.#timer = {
      querySet: this.#device.createQuerySet({ label: 'veil.timer', type: 'timestamp', count: 2 }),
      resolve: this.#device.createBuffer({
        label: 'veil.timerResolve',
        size: 16,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      }),
      free: [...all],
      all,
    };
    return this.#timer;
  }

  /** Reads a timed frame's two timestamps once the GPU is done, then frees the buffer. */
  #readTimer(timer: Timer, readback: GPUBuffer, substeps: number): void {
    readback.mapAsync(GPUMapMode.READ).then(
      () => {
        if (this.#disposed) return;
        const [begin, end] = new BigUint64Array(readback.getMappedRange());
        if (end >= begin) {
          this.#gpuMs = Number(end - begin) / 1e6;
          this.#learnSubstepMs(this.#gpuMs / substeps);
        }
        readback.unmap();
        timer.free.push(readback);
      },
      () => {
        // Destroyed while waiting (the world was disposed): nothing to read.
      },
    );
  }

  /**
   * Without timestamps (Safari may not offer them), times the frame just submitted by when the queue
   * says it is done, from its submission or from the end of the frame before it, whichever is later.
   * That also counts what the page drew in between and the time the answer takes, so it can only
   * read long: good enough to know the GPU is behind, not to report as {@link FrameStats.gpuMs}.
   */
  #timeByQueue(substeps: number): void {
    const submitted = performance.now();
    this.#device.queue.onSubmittedWorkDone().then(
      () => {
        const now = performance.now();
        const ms = now - Math.max(submitted, this.#queueDoneAt);
        this.#queueDoneAt = now;
        this.#learnSubstepMs(ms / substeps);
      },
      () => {
        // The device was lost: nothing to time.
      },
    );
  }

  /** Takes in one measurement of a substep's GPU time (see {@link SUBSTEP_MS_RISE}). */
  #learnSubstepMs(ms: number): void {
    this.#substepMs = Math.min(ms, (this.#substepMs ?? ms) * SUBSTEP_MS_RISE);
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
      force: make('force', 16 * layout.triangleCount, GPUBufferUsage.STORAGE),
      vertexParams: make('vertexParams', layout.vertexParams, storage),
      vertexAnchor: make('vertexAnchor', layout.vertexAnchor, storage),
      clothParams: make('clothParams', layout.clothParams, storage),
      stretchIndices: make('stretchIndices', nonEmpty(layout.stretch.indices), storage),
      stretchRest: make('stretchRest', nonEmpty(layout.stretch.rest), storage),
      stretchCompliance: make('stretchCompliance', nonEmpty(layout.stretch.compliance), storage),
      bendIndices: make('bendIndices', nonEmpty(layout.bend.indices), storage),
      bendRest: make('bendRest', nonEmpty(layout.bend.rest), storage),
      bendCompliance: make('bendCompliance', nonEmpty(layout.bend.compliance), storage),
      bendLambda: make('bendLambda', new Float32Array(Math.max(1, layout.bend.count)), storage),
      ranges: make('ranges', this.#rangesData(layout), GPUBufferUsage.UNIFORM),
      restState: make('restState', layout.restState, storage),
      selfCloth: make('selfCloth', layout.selfCloth, storage),
      restTangled: make('restTangled', layout.restTangled, storage),
      triangleBoundary: make('triangleBoundary', layout.triangleBoundary, storage),
      grid: make(
        'grid',
        4 * ((2 + SELF_BOUNDS_SIZE) * layout.selfGrid.sortedCount + 2 * layout.selfGrid.hashSize),
        GPUBufferUsage.STORAGE,
      ),
      candidates: make(
        'candidates',
        4 * (SELF_CANDIDATES + 1) * layout.vertexCount,
        GPUBufferUsage.STORAGE,
      ),
      selfDelta: make(
        'selfDelta',
        16 * layout.vertexCount,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      ),
      selfPush: make(
        'selfPush',
        4 * (SELF_PUSH_SLOTS * layout.vertexCount + SLEEP_SLOTS),
        GPUBufferUsage.STORAGE,
      ),
      selfSteps: make(
        'selfSteps',
        new Uint8Array(this.#selfStepsData),
        GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      ),
      grabPatch: make('grabPatch', 16 * GRAB_PATCH_MAX, storage),
      grabOffsets: make('grabOffsets', 16 * GRAB_PATCH_MAX, GPUBufferUsage.STORAGE),
      pins: make('pins', 4 * PIN_FLOATS * Math.max(1, layout.pinCount), storage),
    };
  }

  /**
   * Lays out the `SelfStep` uniforms for a layout, `#paramsStride` bytes apart (dynamic offsets): the
   * sort passes' `(k, j)` first, then room for one candidate search per {@link SELF_REFRESH_SUBSTEPS}
   * substeps of the longest frame, whose `horizon` each frame fills in.
   */
  #prepareSelfSteps(layout: WorldLayout): void {
    const { passes, steps } = sortPasses(layout.selfGrid.sortedCount);
    this.#sort = passes;
    const searches = Math.ceil(this.maxSubsteps / SELF_REFRESH_SUBSTEPS);
    this.#selfStepsData = new ArrayBuffer((steps.length + searches) * this.#paramsStride);
    const grid = layout.selfGrid;
    steps.forEach(([k, j], slot) => this.#writeSelfStep(grid, slot, k, j, 0));
    for (let i = 0; i < searches; i++) this.#writeSelfStep(grid, steps.length + i, 0, 0, 0);
  }

  /** Writes `SelfStep` number `slot` (see `selfGrid.wgsl`) for grid `g`. */
  #writeSelfStep(g: SelfGrid, slot: number, k: number, j: number, horizon: number): void {
    const offset = slot * this.#paramsStride;
    const f = new Float32Array(this.#selfStepsData, offset, SELF_STEP_SIZE / 4);
    const u = new Uint32Array(this.#selfStepsData, offset, SELF_STEP_SIZE / 4);
    f[0] = g.cellSize;
    f[1] = g.searchRadius;
    u[2] = g.hashSize - 1;
    u[3] = g.sortedCount;
    f[4] = horizon;
    u[5] = k;
    u[6] = j;
    u[7] = 0;
  }

  /**
   * One `Range { start, count, first }` per color run, `#paramsStride` bytes apart (dynamic
   * offsets): the stretch colors; the bend colors for a substep's first pass (`first` set: λ starts
   * at 0); the bend colors again for later passes; then the whole stretch set and the whole bend set
   * (for {@link EXPERIMENTS}).
   */
  #rangesData(layout: WorldLayout): Uint32Array {
    const runs: [number, number, number][] = [];
    const colorRuns = (set: WorldLayout['bend'], first: number) => {
      for (let c = 0; c + 1 < set.colorStart.length; c++) {
        runs.push([set.colorStart[c], set.colorStart[c + 1] - set.colorStart[c], first]);
      }
    };
    colorRuns(layout.stretch, 0);
    colorRuns(layout.bend, 1);
    colorRuns(layout.bend, 0);
    runs.push([0, layout.stretch.count, 0], [0, layout.bend.count, 1]);
    const stride = this.#paramsStride / 4;
    const data = new Uint32Array(Math.max(1, runs.length) * stride);
    runs.forEach((run, i) => data.set(run, i * stride));
    return data;
  }

  #makeBindGroups(): void {
    const b = this.#buffers!;
    const params: GPUBufferBinding = { buffer: this.#params, size: PARAMS_SIZE };
    const range: GPUBufferBinding = { buffer: b.ranges, size: RANGE_SIZE };
    const step: GPUBufferBinding = { buffer: b.selfSteps, size: SELF_STEP_SIZE };
    const search: KernelName[] = [
      'selfKeys',
      'selfSort',
      'selfSortLocal',
      'selfCells',
      'selfCandidates',
    ];
    const group = (name: KernelName, buffers: GPUBuffer[]) => {
      const uniforms =
        name === 'stretch' || name === 'bend'
          ? [params, range]
          : search.includes(name)
            ? [params, step]
            : [params];
      return this.#device.createBindGroup({
        label: `veil.${name}`,
        layout: this.#kernels[name].layout,
        entries: [
          ...uniforms.map((resource, binding) => ({ binding, resource })),
          ...buffers.map((buffer, i) => ({ binding: uniforms.length + i, resource: { buffer } })),
        ],
      });
    };
    this.#bindGroups = {
      aero: group('aero', [b.pos, b.vel, b.triangles, b.clothParams, b.force]),
      predict: group('predict', [
        b.pos,
        b.prev,
        b.vel,
        b.vertexTriangleStart,
        b.vertexTriangles,
        b.force,
      ]),
      movePins: group('movePins', [b.pos, b.pins]),
      stretch: group('stretch', [
        b.pos,
        b.prev,
        b.stretchIndices,
        b.stretchRest,
        b.stretchCompliance,
      ]),
      bend: group('bend', [
        b.pos,
        b.prev,
        b.bendIndices,
        b.bendRest,
        b.bendCompliance,
        b.bendLambda,
      ]),
      collide: group('collide', [
        b.pos,
        b.prev,
        b.vertexParams,
        b.vertexAnchor,
        this.#colliders,
        b.selfDelta,
        b.restState,
        b.selfPush,
      ]),
      selfKeys: group('selfKeys', [b.pos, b.triangles, b.selfCloth, b.grid]),
      selfSort: group('selfSort', [b.grid]),
      selfSortLocal: group('selfSortLocal', [b.grid]),
      selfCells: group('selfCells', [b.pos, b.vel, b.triangles, b.grid]),
      selfCandidates: group('selfCandidates', [
        b.pos,
        b.vel,
        b.triangles,
        b.grid,
        b.selfCloth,
        b.restState,
        b.vertexParams,
        b.candidates,
      ]),
      untangle: group('untangle', [
        b.pos,
        b.triangles,
        b.candidates,
        b.triangleBoundary,
        b.vertexTriangleStart,
        b.vertexTriangles,
        b.selfDelta,
        b.restTangled,
      ]),
      selfCollide: group('selfCollide', [
        b.pos,
        b.prev,
        b.triangles,
        b.candidates,
        b.vertexParams,
        b.triangleBoundary,
        b.selfDelta,
        b.selfPush,
      ]),
      grabPatch: group('grabPatch', [b.pos, b.prev, b.grabPatch, b.grabOffsets]),
      velocities: group('velocities', [b.pos, b.prev, b.vel, b.vertexParams, b.selfPush]),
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
