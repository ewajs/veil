import { GRAB_PATCH_MAX } from '../model/grabPatch';
import type { ClothRange, WorldLayout } from '../model/layout';
import { movePins } from '../sim/pins';
import type { SubstepPlan } from '../sim/schedule';
import {
  allocateSelfCandidates,
  findSelfCandidates,
  SELF_CANDIDATES,
  SELF_PUSH_SLOTS,
  SELF_REFRESH_SUBSTEPS,
  selfCollisionPushes,
  type SelfCandidates,
} from '../sim/selfCollision';
import { AWAKE, sleepAfter, tangledNear } from '../sim/sleep';
import { untangleDeltas, untangleSlide } from '../sim/untangle';
import type { ClothHandle, WorldOptions } from '../types';
import { WorldCore, type RangeMove } from '../world/WorldCore';
import {
  aeroForces,
  constrainVertices,
  predict,
  pullGrabPatch,
  solveBend,
  solveStretch,
  updateVelocities,
  vertexNormals,
  type CpuState,
  type SubstepParams,
} from './kernels';

/**
 * The CPU reference solver: the same algorithm as the GPU world, in plain TypeScript, one item at a
 * time. It runs anywhere (node, the docs' interactive explorers), backs the physics unit tests, and
 * the browser tests check the GPU against it.
 *
 * It is not meant to be fast: use {@link createWorld} for real time.
 */
export class CpuWorld extends WorldCore {
  #force = new Float32Array(0);
  #bendLambda = new Float32Array(0);
  #self: SelfCandidates | null = null;
  /** Untangling moves, `[x, y, z, marked]` per vertex. */
  #selfDelta = new Float32Array(0);
  /** The self-contacts' sums (see `selfCollisionPushes`). */
  #selfPush = new Int32Array(0);
  /** For how many substeps the cloth near the hand has been asleep (see `sleepAfter`). */
  #asleep = 0;
  /** A soft grab's patch offsets, `[x, y, z, 0]` per patch vertex (see `pullGrabPatch`). */
  #grabOffsets = new Float32Array(4 * GRAB_PATCH_MAX);
  #state: CpuState = {
    pos: new Float32Array(0),
    prev: new Float32Array(0),
    vel: new Float32Array(0),
  };

  /** Creates an empty world. */
  constructor(options: WorldOptions = {}) {
    super(options);
  }

  /** The cloth's current positions, `[x, y, z]` per vertex. A fresh copy each call. */
  positions(cloth: ClothHandle): Float32Array {
    return this.#xyz(this.#state.pos, this.rangeOf(cloth));
  }

  /** The cloth's current velocities, `[vx, vy, vz]` per vertex, m/s. A fresh copy each call. */
  velocities(cloth: ClothHandle): Float32Array {
    return this.#xyz(this.#state.vel, this.rangeOf(cloth));
  }

  /** The cloth's current vertex normals, `[nx, ny, nz]` per vertex (unit length). */
  normals(cloth: ClothHandle): Float32Array {
    const r = this.rangeOf(cloth);
    const { triangles, vertexTriangleStart, vertexTriangles } = this.layout;
    const all = vertexNormals(this.#state.pos, triangles, vertexTriangleStart, vertexTriangles);
    return all.slice(3 * r.vertexStart, 3 * (r.vertexStart + r.vertexCount));
  }

  /** Same as {@link CpuWorld.positions}, as a promise, to match the GPU world. */
  readPositions(cloth: ClothHandle): Promise<Float32Array> {
    return Promise.resolve(this.positions(cloth));
  }

  /** Same as {@link CpuWorld.positions}: the CPU state is never behind. */
  latestPositions(cloth: ClothHandle): Float32Array {
    return this.positions(cloth);
  }

  /** Nothing to free; present to match the GPU world. */
  dispose(): void {}

  /** @inheritDoc */
  protected applyLayout(next: WorldLayout, moves: readonly RangeMove[]): void {
    const old = this.#state;
    const state: CpuState = {
      pos: next.restState.slice(),
      prev: next.restState.slice(),
      vel: new Float32Array(next.restState.length),
    };
    for (const { from, to } of moves) {
      const src = [4 * from.vertexStart, 4 * (from.vertexStart + from.vertexCount)] as const;
      state.pos.set(old.pos.subarray(...src), 4 * to.vertexStart);
      state.prev.set(old.prev.subarray(...src), 4 * to.vertexStart);
      state.vel.set(old.vel.subarray(...src), 4 * to.vertexStart);
    }
    this.#state = state;
    this.#force = new Float32Array(4 * next.triangleCount);
    this.#bendLambda = new Float32Array(next.bend.count);
    this.#self = next.selfGrid.enabled ? allocateSelfCandidates(next) : null;
    this.#selfDelta = new Float32Array(next.restState.length);
    this.#selfPush = new Int32Array(SELF_PUSH_SLOTS * next.vertexCount);
  }

  /** @inheritDoc */
  protected resetRange(range: ClothRange): void {
    const [a, b] = [4 * range.vertexStart, 4 * (range.vertexStart + range.vertexCount)];
    const rest = this.layout.restState.subarray(a, b);
    this.#state.pos.set(rest, a);
    this.#state.prev.set(rest, a);
    this.#state.vel.fill(0, a, b);
    // Pushes of an untangling under way.
    this.#selfDelta.fill(0, a, b);
  }

  /** @inheritDoc */
  protected simulate(plan: SubstepPlan): void {
    const colliders = this.colliderData();
    const pins = this.movingPins();
    const self = this.#self;
    for (let s = 0; s < plan.count; s++) {
      if (self && s % SELF_REFRESH_SUBSTEPS === 0) {
        const horizon = Math.min(SELF_REFRESH_SUBSTEPS, plan.count - s) * plan.dt;
        findSelfCandidates(this.#state.pos, this.#state.vel, this.layout, horizon, self);
      }
      const params: SubstepParams = {
        dt: plan.dt,
        gravity: this.options.gravity,
        time: this.time + s * plan.dt,
        wind: this.wind.velocity,
        gustiness: this.wind.gustiness,
        fraction0: s / plan.count,
        fraction: (s + 1) / plan.count,
        grab: this.substepGrab(s, plan),
        colliders,
        colliderCount: this.colliderCount,
      };
      const { stretch, bend, vertexParams } = this.layout;
      aeroForces(this.#state, this.layout, params, this.#force);
      predict(this.#state, this.layout, this.#force, params);
      movePins(this.#state.pos, pins, params.fraction);
      for (let c = 0; c + 1 < stretch.colorStart.length; c++) {
        solveStretch(
          this.#state,
          stretch,
          stretch.colorStart[c],
          stretch.colorStart[c + 1],
          params,
        );
      }
      for (let i = 0; i < this.options.bendIterations; i++) {
        for (let c = 0; c + 1 < bend.colorStart.length; c++) {
          const [start, end] = [bend.colorStart[c], bend.colorStart[c + 1]];
          solveBend(this.#state, bend, start, end, params, this.#bendLambda, i === 0);
        }
      }
      let tangled = 0;
      if (self) {
        const { pos, prev } = this.#state;
        if (this.options.untangle) {
          untangleDeltas(
            pos,
            this.layout,
            self.candidates,
            SELF_CANDIDATES + 1,
            this.#selfDelta,
            this.substepSlides(s, plan) ? untangleSlide(params.gravity) : undefined,
          );
        } else {
          this.#selfDelta.fill(0);
        }
        if (params.grab) tangled = tangledNear(pos, this.#selfDelta, params.grab.target);
        selfCollisionPushes(
          pos,
          prev,
          this.layout,
          self.candidates,
          this.#selfDelta,
          this.#selfPush,
          plan.dt,
        );
      }
      // After the solve, before the leash and the colliders, which win over the hand.
      if (params.grab) pullGrabPatch(this.#state, params.grab, plan.dt, this.#grabOffsets);
      constrainVertices(
        this.#state,
        this.layout,
        params,
        self ? { delta: this.#selfDelta, push: this.#selfPush, asleep: this.#asleep } : null,
      );
      this.#asleep = sleepAfter(this.#asleep, tangled, params.grab?.sleepLimit ?? AWAKE);
      updateVelocities(this.#state, vertexParams, params);
    }
  }

  /** No limit: the reference keeps to `substepDt`. */
  protected substepLimit(): number {
    return Infinity;
  }

  /** @inheritDoc */
  protected setInverseMass(vertex: number, invMass: number): void {
    this.#state.pos[4 * vertex + 3] = invMass;
  }

  #xyz(data: Float32Array, r: ClothRange): Float32Array {
    const out = new Float32Array(3 * r.vertexCount);
    for (let v = 0; v < r.vertexCount; v++) {
      const o = 4 * (r.vertexStart + v);
      out[3 * v] = data[o];
      out[3 * v + 1] = data[o + 1];
      out[3 * v + 2] = data[o + 2];
    }
    return out;
  }
}

/** Creates a {@link CpuWorld}, the CPU reference solver. */
export function createCpuWorld(options: WorldOptions = {}): CpuWorld {
  return new CpuWorld(options);
}
