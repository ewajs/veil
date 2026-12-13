/**
 * A hand pinching two hanging sheets in turn, the left as one vertex, the right as a patch, for the
 * guide's "Holding and grabbing" chapter.
 */
import { createCpuWorld, type CpuWorld } from '../../../src/cpu/CpuWorld';
import { createGrid } from '../../../src/meshes/grid';
import type { ClothHandle, ClothSpec, Vec3 } from '../../../src/types';

/** Cells along each side of a sheet (30 cm, so 2 cm cells). */
export const PINCH_CELLS = 15;
/** Side of a sheet, meters. */
export const PINCH_SIZE = 0.3;
/** How far the hand pulls the sheet's middle towards the viewer (+z), meters. */
export const PINCH_PULL = 0.12;
/** One pinch: rest, pull, hold, let go; seconds from its start. */
export const PINCH_TIMES = { grab: 0.5, pulled: 1.0, release: 2.0, end: 3.0 };

/** A 30 cm sheet hanging from its top corners, centered on x = `x`. */
export function pinchSheet(x: number): ClothSpec {
  const g = createGrid({
    width: PINCH_SIZE,
    height: PINCH_SIZE,
    columns: PINCH_CELLS,
    rows: PINCH_CELLS,
    center: [x, 1.2, 0],
  });
  const top = PINCH_CELLS * g.stride;
  return {
    positions: g.positions,
    triangles: g.triangles,
    pinned: Uint32Array.from([top, top + PINCH_CELLS]),
  };
}

/** The vertex the hand takes: the middle of the sheet, a little below its center. */
export const PINCH_VERTEX = Math.floor(PINCH_CELLS / 2) * (PINCH_CELLS + 1) + 7;

/** The vertices one cell from {@link PINCH_VERTEX}: left, right, below, above. */
const BESIDE = [-1, 1, -(PINCH_CELLS + 1), PINCH_CELLS + 1].map((d) => PINCH_VERTEX + d);

/**
 * How far the fabric beside the hand lags behind it towards the viewer, meters: the held vertex's
 * z minus the mean z of the four next to it. A sharp tent lags; a held patch doesn't.
 */
export function tentLag(positions: Float32Array): number {
  const z = (v: number) => positions[3 * v + 2];
  return z(PINCH_VERTEX) - BESIDE.reduce((sum, v) => sum + z(v), 0) / BESIDE.length;
}

/**
 * Drives the hand at time `t` of a two-pinch cycle (left sheet, then right): grabs, moves and lets
 * go through `world`. `start` is where each sheet's pinched vertex sat when the cycle began.
 */
export class PinchHand {
  #holding = -1;
  #start: Vec3 = [0, 0, 0];

  /** @param radius Patch radius for the right sheet (the left is always held by one vertex). */
  constructor(
    readonly world: CpuWorld,
    readonly cloths: readonly ClothHandle[],
    readonly radius: number,
  ) {}

  /** Which sheet is being pinched at `t`, or -1 between pinches. */
  static sheetAt(t: number): number {
    const cycle = t % (2 * PINCH_TIMES.end);
    const sheet = cycle < PINCH_TIMES.end ? 0 : 1;
    const local = cycle - sheet * PINCH_TIMES.end;
    return local >= PINCH_TIMES.grab && local < PINCH_TIMES.release ? sheet : -1;
  }

  /** Moves the hand to time `t`: call it before each step. */
  update(t: number): void {
    const sheet = PinchHand.sheetAt(t);
    if (sheet !== this.#holding) {
      if (this.#holding >= 0) this.world.release();
      this.#holding = sheet;
      if (sheet >= 0) {
        const p = this.world.positions(this.cloths[sheet]);
        this.#start = [p[3 * PINCH_VERTEX], p[3 * PINCH_VERTEX + 1], p[3 * PINCH_VERTEX + 2]];
        const radius = sheet === 1 ? this.radius : 0;
        this.world.grab(this.cloths[sheet], PINCH_VERTEX, this.#start, { radius });
      }
    }
    if (sheet < 0) return;
    const local = (t % PINCH_TIMES.end) - PINCH_TIMES.grab;
    const k = Math.min(1, local / (PINCH_TIMES.pulled - PINCH_TIMES.grab));
    const [x, y, z] = this.#start;
    this.world.moveGrab([x, y, z + PINCH_PULL * k]);
  }
}

/** The left (one vertex) and right (patch of `radius`) sheets' tent lag at the end of each hold. */
export function pinchLags(radius: number): [number, number] {
  const world = createCpuWorld();
  const cloths = [world.addCloth(pinchSheet(-0.2)), world.addCloth(pinchSheet(0.2))];
  const hand = new PinchHand(world, cloths, radius);
  const lags: [number, number] = [0, 0];
  const frames = Math.round(2 * PINCH_TIMES.end * 60);
  for (let f = 0; f < frames; f++) {
    const t = f / 60;
    hand.update(t);
    world.step(1 / 60);
    const sheet = PinchHand.sheetAt(t);
    if (sheet >= 0) lags[sheet] = tentLag(world.positions(cloths[sheet]));
  }
  return lags;
}
