/**
 * Browser test harness (`harness.html`): runs the same scene on the GPU world and the CPU reference
 * and reports how far apart they end up. The e2e tests call `window.harness`; there is no UI.
 */
import {
  type CpuWorld,
  createCpuWorld,
  createGrid,
  createWorld,
  type ColliderHandle,
  type ColliderSpec,
  type ClothSpec,
  type Material,
  type Vec3,
  type WindSpec,
  type WorldOptions,
} from '../src';
import { EXPERIMENTS } from '../src/gpu/GpuWorld';
import { crossingEdges, crossingEdgesOfAll, leastGapAbove } from '../test/crossings';
import {
  crumpledSquare,
  pinchSquare,
  sheetsCutStraight,
  speedOver,
  tangledSheets,
} from '../test/scenes';
import { SCENES, type SceneId } from './scenes';

/** How far the GPU's positions are from the CPU reference's, meters. */
export interface Agreement {
  /** Largest distance of any vertex. */
  readonly maxError: number;
  /** Mean distance over the vertices. */
  readonly meanError: number;
  /** Mean height of the cloth on the CPU, meters (to tell "both still" from "both moved alike"). */
  readonly cpuMeanY: number;
  /** Mean height of the cloth on the GPU. */
  readonly gpuMeanY: number;
  /** Largest distance from the cloth's rest shape on the CPU (to tell "still" from "moved alike"). */
  readonly cpuMoved: number;
  /** GPU milliseconds per frame, measured over the run (submits awaited at the end). */
  readonly gpuMsPerFrame: number;
  /** Edges of the CPU's final cloth that pass through its triangles (with `crossings`), else 0. */
  readonly cpuCrossings: number;
  /** Same for the GPU's. */
  readonly gpuCrossings: number;
}

/** Cost of one 60 Hz frame on the GPU for a square cloth of a given size. */
export interface Timing {
  /** Grid cells along each side. */
  readonly cells: number;
  /** Vertices in the cloth. */
  readonly vertices: number;
  /** Compute dispatches per frame, solving constraints color by color, without self-collision. */
  readonly dispatches: number;
  /** GPU milliseconds per frame, color by color (the real solver), without self-collision. */
  readonly coloredMs: number;
  /** Dispatches per frame with self-collision. */
  readonly selfDispatches: number;
  /** GPU milliseconds per frame with self-collision. */
  readonly selfMs: number;
  /**
   * The compute pass's own GPU time per frame from timestamp queries, color by color without and
   * with self-collision (`FrameStats.gpuMs`), or null where the device has no timestamp queries.
   */
  readonly coloredGpuMs: number | null;
  /** As {@link Timing.coloredGpuMs}, with self-collision. */
  readonly selfGpuMs: number | null;
  /** Dispatches per frame with one dispatch per constraint kind (Jacobi's; no self-collision). */
  readonly mergedDispatches: number;
  /** GPU milliseconds per frame with one dispatch per kind: the floor a Jacobi solver could reach. */
  readonly mergedMs: number;
}

/** Extras for {@link Harness.compare}. */
export interface CompareOptions {
  /** World options for both worlds. */
  readonly world?: WorldOptions;
  /** Wind for both worlds. */
  readonly wind?: WindSpec;
  /**
   * Grab `vertex` on the first frame and drag it in a straight line by `by` meters over the run,
   * holding a patch of `radius` around it (see `GrabOptions`).
   */
  readonly drag?: { readonly vertex: number; readonly by: Vec3; readonly radius?: number };
  /** Move every pin of the scene's cloth in a straight line by this much over the run, meters. */
  readonly movePins?: Vec3;
  /**
   * Put a horizontal capsule in place of the scene's colliders, centered at `center`, and turn it
   * about the vertical by `angle` radians over the run, and about its own axis by `spin` (default 0).
   * Its friction is 1.
   */
  readonly turningCapsule?: {
    readonly center: Vec3;
    readonly halfLength: number;
    readonly radius: number;
    readonly angle: number;
    readonly spin?: number;
  };
  /** Bending multiplier for every vertex of the scene's cloth (see `ClothSpec.bendScale`). */
  readonly bendScale?: number;
  /** Self-collision for the scene's cloth (see `ClothSpec.selfCollision`). Default on. */
  readonly selfCollision?: boolean;
  /** Count the edges that pass through the cloth at the end, on both worlds. */
  readonly crossings?: boolean;
  /** Material fields laid over the scene's (see `ClothSpec.material`). */
  readonly material?: Material;
}

/** What `window.harness` offers the e2e tests. */
export interface Harness {
  /**
   * Steps `scene` (its cloth and colliders) for `frames` frames of `frameDt` on both worlds and
   * compares the positions.
   */
  compare(
    scene: SceneId,
    frames: number,
    frameDt: number,
    options?: CompareOptions,
  ): Promise<Agreement>;
  /**
   * Times `frames` frames for square cloths of each size: colored, with one dispatch per kind (both
   * without self-collision), and colored with self-collision.
   */
  timing(sizes: readonly number[], frames: number): Promise<Timing[]>;
  /**
   * Steps the tangled sheets (a patch pulled through another sheet; see `tangledSheets` in
   * `test/scenes.ts`) for `frames` frames of 1/60 s on both worlds. With `down`, two
   * sheets that cut each other straight instead (`sheetsCutStraight`), in gravity that way, too faint
   * to move them: it only says where stuck crossings slide.
   */
  tangle(frames: number, down?: Vec3): Promise<Untangling>;
  /**
   * Pinches a square onto itself and keeps the hand still for `held` seconds (see `pinchSquare` in
   * `test/scenes.ts`), on the GPU and the CPU.
   */
  pinch(held: number): Promise<Pinched>;
  /**
   * Times a cloth given as plain arrays (a consumer's garment, as Cloth dumps it), on the floor,
   * in `wind`: GPU world only. Returns clock and `gpuMs` per frame over `frames` frames after one
   * second, and its crossing edges at the end.
   */
  timeCloth(
    spec: PlainClothSpec,
    frames: number,
    world?: WorldOptions,
    wind?: WindSpec,
  ): Promise<ClothTiming>;
  /**
   * Runs a cloth given as plain arrays on the floor for `seconds`, changing the wind to the next of
   * `winds` every 2 s, on the GPU world. Returns the worst edge stretch (length over rest length),
   * read back every 4 frames, when and where it happened, and the crossing edges at the end.
   */
  stretchCloth(
    spec: PlainClothSpec,
    seconds: number,
    world?: WorldOptions,
    winds?: readonly WindSpec[],
  ): Promise<ClothStretch>;
}

/** What {@link Harness.stretchCloth} measured. */
export interface ClothStretch {
  /** The worst edge's length over its rest length. */
  readonly worst: number;
  /** When it happened, seconds. */
  readonly at: number;
  /** Its two vertices. */
  readonly edge: readonly [number, number];
  /** Crossing edges at the end. */
  readonly crossings: number;
}

/** A {@link ClothSpec} with plain arrays, as it survives JSON. */
export type PlainClothSpec = Omit<
  ClothSpec,
  'positions' | 'triangles' | 'pinned' | 'uvs' | 'bendScale' | 'restBending'
> & {
  readonly positions: number[];
  readonly triangles: number[];
  readonly pinned?: number[];
  readonly uvs?: number[];
  readonly bendScale?: number[];
  readonly restBending?: number[] | 'flat' | 'mesh';
};

/** What {@link Harness.timeCloth} measured. */
export interface ClothTiming {
  /** Clock per frame, ms. */
  readonly ms: number;
  /** Mean `FrameStats.gpuMs`, or null without timestamp queries. */
  readonly gpuMs: number | null;
  /** Crossing edges at the end. */
  readonly crossings: number;
}

/** What {@link Harness.pinch} measured: mean speeds over the cloth, m/s. */
export interface Pinched {
  /** While held, over a quarter second. */
  readonly gpuHeld: number;
  /** The same on the CPU. */
  readonly cpuHeld: number;
  /** After the hand moved 5 cm, over a tenth of a second. */
  readonly gpuWoken: number;
  /** The same on the CPU. */
  readonly cpuWoken: number;
}

/** What {@link Harness.tangle} measured. */
export interface Untangling {
  /** Crossing edges when it starts. */
  readonly startCrossings: number;
  /** Crossing edges at the end, on the GPU. */
  readonly gpuCrossings: number;
  /** Crossing edges at the end, on the CPU. */
  readonly cpuCrossings: number;
  /** Largest distance between the GPU's and the CPU's vertices at the end, meters. */
  readonly maxError: number;
  /** How far the upper sheet is above the lower one where that is least, at the end, GPU, meters. */
  readonly gpuLeastGap: number;
  /** Mean z of the last sheet at the end, GPU, meters. */
  readonly gpuMeanZ: number;
}

declare global {
  interface Window {
    harness?: Harness;
  }
}

/** Fails loudly without a WebGPU adapter: the tests check the GPU path, not a fallback. */
async function device(): Promise<GPUDevice> {
  if (!('gpu' in navigator)) throw new Error('no WebGPU in this browser');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('no WebGPU adapter');
  // Timestamp queries, where offered, so the timing test can read the GPU's own time too.
  const timestamps: GPUFeatureName[] = adapter.features.has('timestamp-query')
    ? ['timestamp-query']
    : [];
  return adapter.requestDevice({ requiredFeatures: timestamps });
}

/** A square cloth `cells` × `cells`, 1 m wide, hanging from its top edge. */
function square(cells: number, selfCollision: boolean): ClothSpec {
  const g = createGrid({ width: 1, height: 1, columns: cells, rows: cells, center: [0, 1.5, 0] });
  const top = cells * g.stride;
  const pinned = Uint32Array.from({ length: g.stride }, (_, i) => top + i);
  return { positions: g.positions, triangles: g.triangles, uvs: g.uvs, pinned, selfCollision };
}

/** GPU milliseconds per frame over `frames` frames, after a warm-up; and dispatches per frame. */
async function timeFrames(
  dev: GPUDevice,
  spec: ClothSpec,
  frames: number,
): Promise<{ ms: number; dispatches: number; gpuMs: number | null }> {
  const world = await createWorld({ device: dev });
  world.addCloth(spec);
  world.setWind({ velocity: [0, 0, 3], gustiness: 0.5 });
  for (let f = 0; f < 30; f++) world.step(1 / 60);
  await dev.queue.onSubmittedWorkDone();
  const started = performance.now();
  const gpu: number[] = [];
  for (let f = 0; f < frames; f++) {
    world.step(1 / 60);
    const g = world.stats.gpuMs;
    if (g !== null) gpu.push(g);
  }
  await dev.queue.onSubmittedWorkDone();
  const ms = (performance.now() - started) / frames;
  const dispatches = world.stats.dispatches;
  world.dispose();
  const gpuMs = gpu.length > 0 ? gpu.reduce((a, b) => a + b, 0) / gpu.length : null;
  return { ms, dispatches, gpuMs };
}

/** A {@link PlainClothSpec} with typed arrays again. */
function typedSpec(plain: PlainClothSpec): ClothSpec {
  const { restBending, ...rest } = plain;
  return {
    ...rest,
    positions: Float32Array.from(plain.positions),
    triangles: Uint32Array.from(plain.triangles),
    pinned: plain.pinned && Uint32Array.from(plain.pinned),
    uvs: plain.uvs && Float32Array.from(plain.uvs),
    bendScale: plain.bendScale && Float32Array.from(plain.bendScale),
    restBending: Array.isArray(restBending) ? Uint8Array.from(restBending) : restBending,
  };
}

function meanY(p: Float32Array): number {
  let sum = 0;
  for (let v = 0; v < p.length / 3; v++) sum += p[3 * v + 1];
  return sum / (p.length / 3);
}

window.harness = {
  async compare(
    id,
    frames,
    frameDt,
    {
      world = {},
      wind,
      drag,
      movePins,
      turningCapsule,
      bendScale,
      selfCollision,
      crossings,
      material,
    } = {},
  ) {
    const scene = SCENES[id]();
    const spec: ClothSpec = {
      ...scene.cloth,
      selfCollision,
      material: { ...scene.cloth.material, ...material },
      bendScale:
        bendScale === undefined
          ? undefined
          : new Float32Array(scene.cloth.positions.length / 3).fill(bendScale),
    };
    const dev = await device();
    const gpu = await createWorld({ ...world, device: dev });
    const cpu = createCpuWorld(world);
    const g = gpu.addCloth(spec);
    const c = cpu.addCloth(spec);
    // The turning capsule's pose after frame f (0 = where it starts).
    const capsuleAt = (f: number): ColliderSpec => {
      const {
        center: [x, y, z],
        halfLength,
        radius,
        angle,
        spin = 0,
      } = turningCapsule!;
      const a = (angle * f) / frames;
      const [dx, dz] = [halfLength * Math.cos(a), -halfLength * Math.sin(a)];
      return {
        kind: 'capsule',
        a: [x - dx, y, z - dz],
        b: [x + dx, y, z + dz],
        radius,
        friction: 1,
        spin: (spin * f) / frames,
      };
    };
    const handles = new Map<typeof cpu | typeof gpu, ColliderHandle>();
    for (const collider of turningCapsule ? [capsuleAt(0)] : scene.colliders) {
      handles.set(gpu, gpu.addCollider(collider));
      handles.set(cpu, cpu.addCollider(collider));
    }
    if (wind) {
      gpu.setWind(wind);
      cpu.setWind(wind);
    }
    // Where the dragged vertex is meant to be after frame f (0 = where it starts).
    const dragTarget = (f: number): Vec3 => {
      const v = drag?.vertex ?? 0;
      const k = f / frames;
      return [0, 1, 2].map(
        (i) => spec.positions[3 * v + i] + k * (drag?.by[i] ?? 0),
      ) as unknown as Vec3;
    };
    // Where the pins are meant to be after frame f.
    const pinsAt = (f: number, by: Vec3) =>
      Float32Array.from(
        [...(spec.pinned ?? [])].flatMap((v) =>
          [0, 1, 2].map((i) => spec.positions[3 * v + i] + (f / frames) * by[i]),
        ),
      );
    const run = (w: typeof cpu | typeof gpu, cloth: typeof c): void => {
      if (drag) w.grab(cloth, drag.vertex, dragTarget(0), { radius: drag.radius });
      for (let f = 0; f < frames; f++) {
        if (drag) w.moveGrab(dragTarget(f + 1));
        if (turningCapsule) w.updateCollider(handles.get(w)!, capsuleAt(f + 1));
        if (movePins) w.updatePins(cloth, pinsAt(f + 1, movePins));
        w.step(frameDt);
      }
    };
    await dev.queue.onSubmittedWorkDone();
    const started = performance.now();
    run(gpu, g);
    await dev.queue.onSubmittedWorkDone();
    const gpuMsPerFrame = (performance.now() - started) / frames;
    run(cpu, c);
    const a = await gpu.readPositions(g);
    const b = cpu.positions(c);
    let maxError = 0;
    let sum = 0;
    for (let v = 0; v < a.length / 3; v++) {
      const d = Math.hypot(
        a[3 * v] - b[3 * v],
        a[3 * v + 1] - b[3 * v + 1],
        a[3 * v + 2] - b[3 * v + 2],
      );
      maxError = Math.max(maxError, d);
      sum += d;
    }
    let cpuMoved = 0;
    for (let i = 0; i < b.length; i++)
      cpuMoved = Math.max(cpuMoved, Math.abs(b[i] - spec.positions[i]));
    gpu.dispose();
    return {
      maxError,
      meanError: sum / (a.length / 3),
      cpuMeanY: meanY(b),
      gpuMeanY: meanY(a),
      cpuMoved,
      gpuMsPerFrame,
      cpuCrossings: crossings ? crossingEdges(spec.triangles, b) : 0,
      gpuCrossings: crossings ? crossingEdges(spec.triangles, a) : 0,
    };
  },
  async tangle(frames, down) {
    const specs = down ? sheetsCutStraight() : tangledSheets();
    const gravity = (down ?? [0, 0, 0]).map((x) => 1e-4 * x) as unknown as Vec3;
    const dev = await device();
    const gpu = await createWorld({ device: dev, gravity });
    const cpu = createCpuWorld({ gravity });
    const g = specs.map((s) => gpu.addCloth(s));
    const c = specs.map((s) => cpu.addCloth(s));
    const count = (p: Float32Array[]) =>
      crossingEdgesOfAll(specs.map((s, i) => [s.triangles, p[i]] as [Uint32Array, Float32Array]));
    const startCrossings = count(specs.map((s) => s.positions));
    if (down) {
      // Stuck crossings slide only for a while after a hand lets go.
      for (const [world, cloth] of [[gpu, g[0]] as const, [cpu, c[0]] as const]) {
        world.grab(cloth, 0, specs[0].positions.subarray(0, 3) as unknown as Vec3);
        world.release();
      }
    }
    for (let f = 0; f < frames; f++) {
      gpu.step(1 / 60);
      cpu.step(1 / 60);
    }
    const a = await Promise.all(g.map((h) => gpu.readPositions(h)));
    const b = c.map((h) => cpu.positions(h));
    let maxError = 0;
    a.forEach((p, i) => {
      for (let k = 0; k < p.length; k += 3) {
        const d = Math.hypot(p[k] - b[i][k], p[k + 1] - b[i][k + 1], p[k + 2] - b[i][k + 2]);
        maxError = Math.max(maxError, d);
      }
    });
    gpu.dispose();
    return {
      startCrossings,
      gpuCrossings: count(a),
      cpuCrossings: count(b),
      maxError,
      gpuLeastGap: leastGapAbove(specs[0].triangles, a[0], a[1]),
      gpuMeanZ: a[1].reduce((sum, x, i) => (i % 3 === 2 ? sum + x : sum), 0) / (a[1].length / 3),
    };
  },
  async pinch(held) {
    const gpu = await createWorld({ device: await device() });
    const measure = async (world: typeof gpu | CpuWorld) => {
      const cloth = world.addCloth(crumpledSquare(0.8, true));
      const [x, y, z] = await pinchSquare(world, cloth, held);
      const still = await speedOver(world, cloth, 0.25);
      world.moveGrab([x + 0.05, y, z]);
      for (let f = 0; f < 6; f++) world.step(1 / 60);
      return [still, await speedOver(world, cloth, 0.1)];
    };
    const [gpuHeld, gpuWoken] = await measure(gpu);
    const [cpuHeld, cpuWoken] = await measure(createCpuWorld());
    gpu.dispose();
    return { gpuHeld, cpuHeld, gpuWoken, cpuWoken };
  },
  async timeCloth(plain, frames, world = {}, wind) {
    const spec = typedSpec(plain);
    const dev = await device();
    const gpu = await createWorld({ ...world, device: dev });
    const cloth = gpu.addCloth(spec);
    gpu.addCollider({ kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] });
    if (wind) gpu.setWind(wind);
    for (let f = 0; f < 60; f++) gpu.step(1 / 60);
    await dev.queue.onSubmittedWorkDone();
    const started = performance.now();
    const times: number[] = [];
    for (let f = 0; f < frames; f++) {
      gpu.step(1 / 60);
      const g = gpu.stats.gpuMs;
      if (g !== null) times.push(g);
    }
    await dev.queue.onSubmittedWorkDone();
    const ms = (performance.now() - started) / frames;
    const p = await gpu.readPositions(cloth);
    gpu.dispose();
    return {
      ms,
      gpuMs: times.length > 0 ? times.reduce((a, b) => a + b, 0) / times.length : null,
      crossings: crossingEdges(spec.triangles, p),
    };
  },
  async stretchCloth(plain, seconds, world = {}, winds = []) {
    const spec = typedSpec(plain);
    const dev = await device();
    const gpu = await createWorld({ ...world, device: dev });
    const cloth = gpu.addCloth(spec);
    gpu.addCollider({ kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] });
    const t = spec.triangles;
    const r = spec.positions;
    const length = (p: Float32Array, a: number, b: number) =>
      Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
    let worst = 0;
    let at = 0;
    let edge: [number, number] = [0, 0];
    let p = r;
    const frames = Math.round(seconds * 60);
    for (let f = 0; f < frames; f++) {
      if (f % 120 === 0 && winds.length > 0)
        gpu.setWind(winds[Math.min(f / 120, winds.length - 1)]);
      gpu.step(1 / 60);
      if (f % 4 !== 3) continue;
      p = await gpu.readPositions(cloth);
      for (let i = 0; i < t.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const a = t[i + k];
          const b = t[i + ((k + 1) % 3)];
          const ratio = length(p, a, b) / length(r, a, b);
          if (ratio > worst) {
            worst = ratio;
            at = (f + 1) / 60;
            edge = [a, b];
          }
        }
      }
    }
    gpu.dispose();
    return { worst, at, edge, crossings: crossingEdges(t, p) };
  },
  async timing(sizes, frames) {
    const dev = await device();
    const out: Timing[] = [];
    for (const cells of sizes) {
      const spec = square(cells, false);
      const colored = await timeFrames(dev, spec, frames);
      const self = await timeFrames(dev, square(cells, true), frames);
      EXPERIMENTS.oneDispatchPerKind = true;
      try {
        const merged = await timeFrames(dev, spec, frames);
        out.push({
          cells,
          vertices: spec.positions.length / 3,
          dispatches: colored.dispatches,
          coloredMs: colored.ms,
          selfDispatches: self.dispatches,
          selfMs: self.ms,
          coloredGpuMs: colored.gpuMs,
          selfGpuMs: self.gpuMs,
          mergedDispatches: merged.dispatches,
          mergedMs: merged.ms,
        });
      } finally {
        EXPERIMENTS.oneDispatchPerKind = false;
      }
    }
    return out;
  },
};
