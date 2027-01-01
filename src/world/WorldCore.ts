import { buildClothModel, type ClothModel } from '../model/cloth';
import { buildGrabPatch, type GrabPatch } from '../model/grabPatch';
import { buildLayout, type ClothRange, type WorldLayout } from '../model/layout';
import { sleepLimit, SLEEP_STILL_REACH } from '../sim/sleep';
import { UNTANGLE_SLIDE_TIME } from '../sim/untangle';
import {
  colliderTravel,
  packColliders,
  resolveCollider,
  type ResolvedCollider,
} from '../sim/colliders';
import { packMovingPins, type PinMotion } from '../sim/pins';
import { planSubsteps, type SubstepPlan } from '../sim/schedule';
import {
  DEFAULT_BEND_ITERATIONS,
  DEFAULT_GRAVITY,
  DEFAULT_MAX_FRAME_DT,
  DEFAULT_SUBSTEP_DT,
  MAX_COLLIDERS,
  type ClothHandle,
  type ClothSpec,
  type ColliderHandle,
  type ColliderSpec,
  type GrabOptions,
  type Vec3,
  type WindSpec,
  type WorldOptions,
} from '../types';

/** A cloth's range before and after a change of layout, so its current state can be carried over. */
export interface RangeMove {
  /** Where the cloth was. */
  readonly from: ClothRange;
  /** Where it is now. */
  readonly to: ClothRange;
}

/** Settings every world keeps, with defaults filled in. */
export interface ResolvedOptions {
  /** See {@link WorldOptions.substepDt}. */
  readonly substepDt: number;
  /** See {@link WorldOptions.maxFrameDt}. */
  readonly maxFrameDt: number;
  /** See {@link WorldOptions.gravity}. */
  readonly gravity: Vec3;
  /** See {@link WorldOptions.bendIterations}. */
  readonly bendIterations: number;
  /** See {@link WorldOptions.untangle}. */
  readonly untangle: boolean;
}

interface ClothEntry {
  readonly handle: ClothHandle;
  readonly model: ClothModel;
  /** Where its pins are at both ends of the coming frame. */
  readonly pins: PinMotion;
  /** Where its pins were the last time one moved for good (see `SLEEP_STILL_REACH`). */
  readonly pinsRested: Float32Array;
}

/** A cloth's pins at rest. */
function restPins(model: ClothModel): PinMotion {
  const at = new Float32Array(3 * model.pinned.length);
  model.pinned.forEach((v, k) => at.set(model.restPositions.subarray(3 * v, 3 * v + 3), 3 * k));
  return { vertices: model.pinned, from: at, to: at.slice() };
}

interface ColliderEntry {
  readonly handle: ColliderHandle;
  /** Pose at the start of the coming frame. */
  from: ResolvedCollider;
  /** Pose at its end. */
  to: ResolvedCollider;
  /** Pose the last time it moved for good (see `SLEEP_STILL_REACH`). */
  rested: ResolvedCollider;
}

/** The vertex being dragged, if any. */
interface Grab {
  readonly cloth: ClothHandle;
  /** World vertex index. */
  readonly vertex: number;
  /** Target at the start of the coming frame. */
  from: Vec3;
  /** Target at its end. */
  to: Vec3;
  /** The patch held around it (world indices), or null for a hard grab of one vertex. */
  readonly patch: GrabPatch | null;
  /** Whether the patch's offsets from the grabbed vertex have been taken (on the first substep). */
  captured: boolean;
  /** The target at the last time it moved for good (see `SLEEP_STILL_REACH`), … */
  restedAt: Vec3;
  /** … and how long it has stayed there, no body moving either, seconds of simulated time. */
  restedFor: number;
}

/** Where the grabbed vertex goes in one substep. */
export interface SubstepGrab {
  /** World vertex index. */
  readonly vertex: number;
  /** Where it is at the end of the substep, meters. */
  readonly target: Vec3;
  /** The patch held around it (world indices), or null. */
  readonly patch: GrabPatch | null;
  /**
   * Whether this substep takes the patch's offsets: each patch vertex's position minus the grabbed
   * vertex's, at the substep's start. True on the first substep after `grab`.
   */
  readonly capture: boolean;
  /**
   * How tangled the cloth near the hand may be to fall asleep, by how long the hand has kept still
   * (see `sleepLimit`).
   */
  readonly sleepLimit: number;
}

/**
 * What the GPU world and the CPU reference share: the list of cloths, the merged layout, the substep
 * schedule and the simulated clock. Subclasses own the state (GPU buffers or typed arrays) and run
 * the passes.
 */
export abstract class WorldCore {
  /** Settings, defaults filled in. */
  protected readonly options: ResolvedOptions;
  /** The current merged layout of every cloth. */
  protected layout: WorldLayout = buildLayout([]);
  /** Simulated time since the world was created, seconds. */
  protected time = 0;
  /** The current wind, gustiness filled in. */
  protected wind: Required<WindSpec> = { velocity: [0, 0, 0], gustiness: 0 };
  #cloths: ClothEntry[] = [];
  #nextId = 1;
  #colliders: ColliderEntry[] = [];
  #nextColliderId = 1;
  #grab: Grab | null = null;
  /** When a grab was last let go, on the simulated clock. */
  #releasedAt = -Infinity;

  /** Fills in defaults and validates the options. */
  protected constructor(options: WorldOptions) {
    this.options = {
      substepDt: options.substepDt ?? DEFAULT_SUBSTEP_DT,
      maxFrameDt: options.maxFrameDt ?? DEFAULT_MAX_FRAME_DT,
      gravity: options.gravity ?? DEFAULT_GRAVITY,
      bendIterations: options.bendIterations ?? DEFAULT_BEND_ITERATIONS,
      untangle: options.untangle ?? true,
    };
    if (!(this.options.substepDt > 0)) throw new Error('[veil] substepDt must be positive');
    const it = this.options.bendIterations;
    if (!Number.isInteger(it) || it < 1) {
      throw new Error('[veil] bendIterations must be a whole number, 1 or more');
    }
    if (!(this.options.maxFrameDt >= this.options.substepDt)) {
      throw new Error('[veil] maxFrameDt must be at least substepDt');
    }
  }

  /** The most substeps one frame can take. */
  protected get maxSubsteps(): number {
    return planSubsteps(this.options.maxFrameDt, this.options.substepDt, this.options.maxFrameDt)
      .count;
  }

  /**
   * Adds a cloth in its rest shape, at rest. Other cloths keep their current state.
   *
   * @throws If the spec is invalid: arrays of the wrong length, indices out of range, triangles with
   *   no area or a non-positive density.
   */
  addCloth(spec: ClothSpec): ClothHandle {
    const model = buildClothModel(spec);
    const pins = restPins(model);
    const entry: ClothEntry = {
      handle: { id: this.#nextId++ },
      model,
      pins,
      pinsRested: pins.to.slice(),
    };
    this.#relayout([...this.#cloths, entry]);
    return entry.handle;
  }

  /** Removes a cloth. Other cloths keep their current state. Unknown handles are ignored. */
  removeCloth(cloth: ClothHandle): void {
    const rest = this.#cloths.filter((e) => e.handle.id !== cloth.id);
    if (rest.length !== this.#cloths.length) this.#relayout(rest);
  }

  /**
   * Sets the wind. Cheap: call it every frame to change it smoothly. `{ velocity: [0, 0, 0] }` is
   * still air, which still slows the cloth down (air drag).
   */
  setWind(wind: WindSpec): void {
    const gustiness = wind.gustiness ?? 0;
    if (!wind.velocity.every(Number.isFinite))
      throw new Error('[veil] wind velocity must be finite');
    if (!(gustiness >= 0 && gustiness <= 1)) throw new Error('[veil] gustiness must be in [0, 1]');
    this.wind = { velocity: [...wind.velocity], gustiness };
  }

  /**
   * Moves a cloth's pinned vertices, as when what holds it moves: a waistband on a walking body, a
   * curtain's rings on their rail. Call it between frames: during the next `step` the pins move
   * smoothly from where they were to here and pull the cloth along, as `updateCollider` moves a
   * collider. They stay there until moved again.
   *
   * The cloth's `attachments` keep their lengths: a vertex is leashed to its pin wherever the pin is.
   *
   * @param positions `[x, y, z]` per pin, meters, in the order of the cloth's `pinned`.
   * @throws If the cloth is unknown, or the positions aren't finite or don't match its pins.
   */
  updatePins(cloth: ClothHandle, positions: Float32Array): void {
    const { pins } = this.#entryOf(cloth);
    if (positions.length !== pins.to.length) {
      throw new Error(
        `[veil] updatePins needs x, y, z for each of the cloth's ${pins.vertices.length} pins`,
      );
    }
    if (!positions.every(Number.isFinite)) throw new Error('[veil] pin positions must be finite');
    pins.to.set(positions);
  }

  /**
   * Puts a cloth back in its rest shape, at rest, its pins too (letting go of it if it was grabbed).
   */
  reset(cloth: ClothHandle): void {
    const range = this.rangeOf(cloth);
    if (this.#grab?.cloth.id === cloth.id) this.release();
    this.resetRange(range);
    const { model, pins } = this.#entryOf(cloth);
    const rest = restPins(model);
    pins.from.set(rest.from);
    pins.to.set(rest.to);
  }

  /**
   * Adds a solid shape that every cloth collides with.
   *
   * @throws If the shape is invalid (see {@link ColliderSpec}) or the world already holds
   *   {@link MAX_COLLIDERS} colliders.
   */
  addCollider(spec: ColliderSpec): ColliderHandle {
    if (this.#colliders.length >= MAX_COLLIDERS) {
      throw new Error(`[veil] a world holds at most ${MAX_COLLIDERS} colliders`);
    }
    const pose = resolveCollider(spec);
    const handle = { colliderId: this.#nextColliderId++ };
    this.#colliders.push({ handle, from: pose, to: pose, rested: pose });
    return handle;
  }

  /**
   * Moves or reshapes a collider. Call it between frames: during the next `step` the collider moves
   * smoothly from where it was to here, and pushes and drags the cloth along. Changing its kind makes
   * it jump instead.
   *
   * @throws If the shape is invalid or the collider unknown.
   */
  updateCollider(collider: ColliderHandle, spec: ColliderSpec): void {
    const entry = this.#colliders.find((e) => e.handle.colliderId === collider.colliderId);
    if (!entry) throw new Error(`[veil] unknown collider ${collider.colliderId}`);
    entry.to = resolveCollider(spec);
    if (entry.to.kind !== entry.from.kind) entry.from = entry.to;
  }

  /** Removes a collider. Unknown handles are ignored. */
  removeCollider(collider: ColliderHandle): void {
    this.#colliders = this.#colliders.filter((e) => e.handle.colliderId !== collider.colliderId);
    // What lay on it has to fall.
    if (this.#grab) this.#grab.restedFor = 0;
  }

  /**
   * Grabs one vertex of a cloth and holds it at `target` (meters), as a mouse or a hand would. The
   * vertex follows the target exactly, moving smoothly through each frame's substeps; the rest of the
   * cloth follows it. With `options.radius`, a patch around the vertex follows too, keeping the
   * shape it had when grabbed (see {@link GrabOptions}). One grab at a time: grabbing again lets go
   * of the previous vertex.
   *
   * @throws If the cloth is unknown, the vertex out of range or the radius negative.
   */
  grab(cloth: ClothHandle, vertex: number, target: Vec3, options: GrabOptions = {}): void {
    const range = this.rangeOf(cloth);
    if (!(Number.isInteger(vertex) && vertex >= 0 && vertex < range.vertexCount)) {
      throw new Error(`[veil] vertex ${vertex} is not in cloth ${cloth.id}`);
    }
    if (!target.every(Number.isFinite)) throw new Error('[veil] grab target must be finite');
    const radius = options.radius ?? 0;
    if (!(radius >= 0 && Number.isFinite(radius))) {
      throw new Error('[veil] grab radius must be 0 or more');
    }
    this.release();
    const world = range.vertexStart + vertex;
    let patch: GrabPatch | null = null;
    if (radius > 0) {
      const model = this.modelOf(cloth);
      const local = buildGrabPatch(model.restPositions, model.triangles, vertex, radius);
      if (local.vertices.length > 0) {
        patch = {
          vertices: local.vertices.map((v) => v + range.vertexStart),
          falloff: local.falloff,
        };
      }
    }
    this.setInverseMass(world, 0);
    if (patch) {
      // Held vertices are heavier, the more firmly held: the constraints then move the free fabric
      // around the patch rather than the patch, whose corrections the pull would undo (and the
      // fabric around it, left stretched, would spring back on release).
      const rest = this.layout.restState;
      patch.vertices.forEach((v, k) => {
        this.setInverseMass(v, rest[4 * v + 3] * (1 - patch.falloff[k]));
      });
    }
    this.#grab = {
      cloth,
      vertex: world,
      from: [...target],
      to: [...target],
      patch,
      captured: false,
      restedAt: [...target],
      restedFor: 0,
    };
  }

  /** Moves the grabbed vertex's target. Does nothing when nothing is grabbed. */
  moveGrab(target: Vec3): void {
    if (!target.every(Number.isFinite)) throw new Error('[veil] grab target must be finite');
    if (this.#grab) this.#grab.to = [...target];
  }

  /** Lets go of the grabbed vertex: it keeps the velocity it had and falls with the cloth. */
  release(): void {
    const g = this.#grab;
    if (!g) return;
    this.#grab = null;
    this.#releasedAt = this.time;
    const rest = this.layout.restState;
    this.setInverseMass(g.vertex, rest[4 * g.vertex + 3]);
    for (const v of g.patch?.vertices ?? []) this.setInverseMass(v, rest[4 * v + 3]);
    if (!g.captured) return; // no step since the grab: nothing has moved
    // A pin let go stays where the hand left it, until it is moved again.
    const { pins } = this.#entryOf(g.cloth);
    const local = g.vertex - this.rangeOf(g.cloth).vertexStart;
    pins.vertices.forEach((v, k) => {
      if (v !== local) return;
      pins.from.set(g.from, 3 * k);
      pins.to.set(g.from, 3 * k);
    });
  }

  /**
   * Advances the simulation by one rendered frame: clamps `frameDt` to `maxFrameDt` and runs equal
   * substeps no longer than `substepDt` (on the GPU, fewer when it can't keep up).
   */
  step(frameDt: number): void {
    const { substepDt, maxFrameDt } = this.options;
    const plan = planSubsteps(frameDt, substepDt, maxFrameDt, this.substepLimit(frameDt));
    if (plan.count === 0 || this.#cloths.length === 0) return;
    const g = this.#grab;
    if (g && this.#stirred(g)) g.restedFor = 0;
    this.simulate(plan);
    this.time += plan.count * plan.dt;
    for (const c of this.#colliders) c.from = c.to;
    for (const { pins } of this.#cloths) pins.from.set(pins.to);
    if (g) {
      g.from = g.to;
      g.captured = true;
      g.restedFor += plan.count * plan.dt;
    }
  }

  /**
   * Whether the hand, a collider or a pin has moved more than {@link SLEEP_STILL_REACH} since it last
   * did. Near or far: a body turns as one, and takes the whole garment with it.
   */
  #stirred(g: Grab): boolean {
    const far = (p: ArrayLike<number>, q: ArrayLike<number>, o = 0) =>
      Math.hypot(p[o] - q[o], p[o + 1] - q[o + 1], p[o + 2] - q[o + 2]) > SLEEP_STILL_REACH;
    let stirred = false;
    if (far(g.to, g.restedAt)) {
      g.restedAt = g.to;
      stirred = true;
    }
    for (const c of this.#colliders) {
      if (colliderTravel(c.rested, c.to) <= SLEEP_STILL_REACH) continue;
      c.rested = c.to;
      stirred = true;
    }
    for (const { pins, pinsRested } of this.#cloths) {
      for (let o = 0; o < pinsRested.length; o += 3) {
        if (!far(pins.to, pinsRested, o)) continue;
        pinsRested.set(pins.to);
        stirred = true;
        break;
      }
    }
    return stirred;
  }

  /** The most substeps a frame of `frameDt` seconds may take. */
  protected abstract substepLimit(frameDt: number): number;

  /** Number of colliders. */
  protected get colliderCount(): number {
    return this.#colliders.length;
  }

  /** Every collider packed for the kernels (see `packColliders`), poses at both ends of the frame. */
  protected colliderData(): Float32Array<ArrayBuffer> {
    return packColliders(this.#colliders);
  }

  /** The pins that move in the coming frame, packed for the kernels (see `packMovingPins`). */
  protected movingPins(): Float32Array<ArrayBuffer> {
    const cloths = this.#cloths.map(({ pins }, i) => ({
      pins,
      vertexStart: this.layout.ranges[i].vertexStart,
    }));
    return packMovingPins(cloths, this.#grab?.vertex ?? null);
  }

  /** The grabbed vertex and where it is at the end of substep `s` of `plan`, or null. */
  protected substepGrab(s: number, plan: SubstepPlan): SubstepGrab | null {
    const g = this.#grab;
    if (!g) return null;
    const f = (s + 1) / plan.count;
    const [x0, y0, z0] = g.from;
    const [x1, y1, z1] = g.to;
    return {
      vertex: g.vertex,
      target: [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, z0 + (z1 - z0) * f],
      patch: g.patch,
      capture: s === 0 && !g.captured,
      sleepLimit: sleepLimit(g.restedFor + s * plan.dt),
    };
  }

  /** Whether stuck crossings slide down in substep `s` of `plan` (see `UNTANGLE_SLIDE`). */
  protected substepSlides(s: number, plan: SubstepPlan): boolean {
    return !this.#grab && this.time + s * plan.dt - this.#releasedAt < UNTANGLE_SLIDE_TIME;
  }

  /** The cloth's range in the current layout. */
  protected rangeOf(cloth: ClothHandle): ClothRange {
    const i = this.#cloths.findIndex((e) => e.handle.id === cloth.id);
    if (i < 0) throw new Error(`[veil] unknown cloth ${cloth.id}`);
    return this.layout.ranges[i];
  }

  /** The cloth's model. */
  protected modelOf(cloth: ClothHandle): ClothModel {
    return this.#entryOf(cloth).model;
  }

  #entryOf(cloth: ClothHandle): ClothEntry {
    const entry = this.#cloths.find((e) => e.handle.id === cloth.id);
    if (!entry) throw new Error(`[veil] unknown cloth ${cloth.id}`);
    return entry;
  }

  /** Installs a new layout: new cloths start at rest, `moves` carry surviving cloths' state over. */
  protected abstract applyLayout(next: WorldLayout, moves: readonly RangeMove[]): void;

  /** Puts one range back in its rest state. */
  protected abstract resetRange(range: ClothRange): void;

  /** Runs `plan.count` substeps of `plan.dt`, starting at {@link WorldCore.time}. */
  protected abstract simulate(plan: SubstepPlan): void;

  /** Sets one vertex's inverse mass in the live state (0 holds it still for the solver). */
  protected abstract setInverseMass(vertex: number, invMass: number): void;

  #relayout(next: ClothEntry[]): void {
    this.release();
    const nextLayout = buildLayout(next.map((e) => e.model));
    const moves: RangeMove[] = [];
    next.forEach((entry, i) => {
      const before = this.#cloths.indexOf(entry);
      if (before >= 0) moves.push({ from: this.layout.ranges[before], to: nextLayout.ranges[i] });
    });
    this.applyLayout(nextLayout, moves);
    this.layout = nextLayout;
    this.#cloths = next;
  }
}
