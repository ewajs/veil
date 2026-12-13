import { buildClothModel, type ClothModel } from '../model/cloth';
import { buildLayout, type ClothRange, type WorldLayout } from '../model/layout';
import { planSubsteps, type SubstepPlan } from '../sim/schedule';
import {
  DEFAULT_GRAVITY,
  DEFAULT_MAX_FRAME_DT,
  DEFAULT_SUBSTEP_DT,
  type ClothHandle,
  type ClothSpec,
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
}

interface ClothEntry {
  readonly handle: ClothHandle;
  readonly model: ClothModel;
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

  /** Fills in defaults and validates the options. */
  protected constructor(options: WorldOptions) {
    this.options = {
      substepDt: options.substepDt ?? DEFAULT_SUBSTEP_DT,
      maxFrameDt: options.maxFrameDt ?? DEFAULT_MAX_FRAME_DT,
      gravity: options.gravity ?? DEFAULT_GRAVITY,
    };
    if (!(this.options.substepDt > 0)) throw new Error('[veil] substepDt must be positive');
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
    const entry: ClothEntry = { handle: { id: this.#nextId++ }, model: buildClothModel(spec) };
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

  /** Puts a cloth back in its rest shape, at rest. */
  reset(cloth: ClothHandle): void {
    this.resetRange(this.rangeOf(cloth));
  }

  /**
   * Advances the simulation by one rendered frame: clamps `frameDt` to `maxFrameDt` and runs equal
   * substeps no longer than `substepDt`.
   */
  step(frameDt: number): void {
    const plan = planSubsteps(frameDt, this.options.substepDt, this.options.maxFrameDt);
    if (plan.count === 0 || this.#cloths.length === 0) return;
    this.simulate(plan);
    this.time += plan.count * plan.dt;
  }

  /** The cloth's range in the current layout. */
  protected rangeOf(cloth: ClothHandle): ClothRange {
    const i = this.#cloths.findIndex((e) => e.handle.id === cloth.id);
    if (i < 0) throw new Error(`[veil] unknown cloth ${cloth.id}`);
    return this.layout.ranges[i];
  }

  /** The cloth's model. */
  protected modelOf(cloth: ClothHandle): ClothModel {
    const entry = this.#cloths.find((e) => e.handle.id === cloth.id);
    if (!entry) throw new Error(`[veil] unknown cloth ${cloth.id}`);
    return entry.model;
  }

  /** Installs a new layout: new cloths start at rest, `moves` carry surviving cloths' state over. */
  protected abstract applyLayout(next: WorldLayout, moves: readonly RangeMove[]): void;

  /** Puts one range back in its rest state. */
  protected abstract resetRange(range: ClothRange): void;

  /** Runs `plan.count` substeps of `plan.dt`, starting at {@link WorldCore.time}. */
  protected abstract simulate(plan: SubstepPlan): void;

  #relayout(next: ClothEntry[]): void {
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
