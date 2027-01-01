/**
 * Sleep, on the CPU reference: when cloth bunched in a hand that keeps still falls asleep, what wakes
 * it, and what still moves it.
 */
import { describe, expect, it } from 'vitest';
import { CpuWorld, createCpuWorld } from '../src/cpu/CpuWorld';
import { createGrid } from '../src/meshes/grid';
import {
  AWAKE,
  SLEEP_AFTER,
  SLEEP_LATEST,
  SLEEP_MOBILITY,
  SLEEP_RAMP,
  SLEEP_REACH,
  SLEEP_TANGLED,
  SLEEP_TANGLED_LATE,
  SLEEP_TANGLED_TIME,
  sleepAfter,
  sleepLimit,
  sleepShare,
  tangledNear,
} from '../src/sim/sleep';
import { UNTANGLE_SLIDE_TIME } from '../src/sim/untangle';
import { crumpledSquare, hangingSquare, pinchSquare, run, speedOver } from './scenes';

describe('falling asleep', () => {
  it('waits for untangling to do its work, and less and less so', () => {
    expect(sleepLimit(0)).toBe(AWAKE);
    expect(sleepLimit(SLEEP_AFTER - 0.01)).toBe(AWAKE);
    expect(sleepLimit(SLEEP_AFTER)).toBe(SLEEP_TANGLED);
    const half = sleepLimit((SLEEP_AFTER + SLEEP_TANGLED_TIME) / 2);
    expect(half).toBe((SLEEP_TANGLED + SLEEP_TANGLED_LATE) / 2);
    expect(sleepLimit(SLEEP_TANGLED_TIME)).toBe(SLEEP_TANGLED_LATE);
    expect(sleepLimit(SLEEP_LATEST - 0.01)).toBe(SLEEP_TANGLED_LATE);
    expect(sleepLimit(SLEEP_LATEST)).toBeGreaterThan(1e6);
  });

  it('only cloth that is tangled a little does, and it stays asleep until it must wake', () => {
    expect(sleepAfter(0, 5, 4)).toBe(0);
    expect(sleepAfter(0, 0, 4)).toBe(0);
    expect(sleepAfter(0, 4, 4)).toBe(1);
    expect(sleepAfter(1, 100, 4)).toBe(2);
    expect(sleepAfter(SLEEP_RAMP, 0, 4)).toBe(SLEEP_RAMP);
    expect(sleepAfter(SLEEP_RAMP, 4, AWAKE)).toBe(0);
  });

  it('bit by bit, in full near the hand and not at all out of reach', () => {
    expect(sleepShare(SLEEP_RAMP, 0)).toBeCloseTo(SLEEP_MOBILITY);
    expect(sleepShare(SLEEP_RAMP, SLEEP_REACH / 2)).toBeCloseTo(SLEEP_MOBILITY);
    expect(sleepShare(SLEEP_RAMP / 2, 0)).toBeCloseTo(Math.sqrt(SLEEP_MOBILITY));
    expect(sleepShare(SLEEP_RAMP, 0.75 * SLEEP_REACH)).toBeCloseTo(Math.sqrt(SLEEP_MOBILITY));
    expect(sleepShare(SLEEP_RAMP, SLEEP_REACH)).toBe(1);
    expect(sleepShare(0, 0)).toBe(1);
  });

  it('counts the vertices in a crossing within reach', () => {
    const pos = Float32Array.of(0, 0, 0, 1, 0.1, 0, 0, 1, 0.2, 0, 0, 1, 0.5, 0, 0, 1);
    const delta = Float32Array.of(0, 0, 0, 17, 0, 0, 0, 0, 0, 0, 0, 330, 0, 0, 0, 17);
    expect(tangledNear(pos, delta, [0, 0, 0])).toBe(2);
  });
});

/** A world whose substep settings a test can read. */
class Probe extends CpuWorld {
  #first = { count: 1, dt: 1 / 600 };
  get awake() {
    return this.substepGrab(0, this.#first)!.sleepLimit === AWAKE;
  }
  get slides() {
    return this.substepSlides(0, this.#first);
  }
}

describe('a hand', () => {
  const scene = () => {
    const world = new Probe();
    const cloth = world.addCloth(createGrid({ width: 0.1, height: 0.1, columns: 1, rows: 1 }));
    return { world, cloth };
  };

  it('lets cloth fall asleep once it has stayed about the same place for a moment', () => {
    const { world, cloth } = scene();
    world.grab(cloth, 0, [0, 0, 0]);
    let x = 0;
    /** Moves the hand to what `to` gives each 1/60 s frame for `seconds`; whether cloth stays awake. */
    const after = (seconds: number, to: (frame: number) => number) => {
      for (let f = 0; f < 60 * seconds; f++) {
        world.moveGrab([(x = to(f)), 0, 0]);
        world.step(1 / 60);
      }
      return world.awake;
    };
    expect(after(SLEEP_AFTER - 0.1, () => 0)).toBe(true);
    expect(after(0.2, () => 0)).toBe(false);
    expect(after(0.5, (f) => 0.005 * (-1) ** f)).toBe(false); // a trembling finger
    expect(after(0.5, () => x + 0.005)).toBe(true); // 0.3 m/s
    expect(after(SLEEP_AFTER + 0.1, () => x)).toBe(false);
  });

  it('keeps cloth awake while the body or a pin moves', () => {
    const world = new Probe();
    const grid = createGrid({ width: 0.1, height: 0.1, columns: 1, rows: 1 });
    const cloth = world.addCloth({ ...grid, pinned: Uint32Array.of(2) });
    const pin = grid.positions.slice(6, 9);
    const at = (x: number, spin = 0) =>
      ({ kind: 'capsule', a: [5 + x, 0, 0], b: [5 + x, 1, 0], radius: 0.1, spin }) as const;
    const body = world.addCollider(at(0));
    world.grab(cloth, 0, [0, 0, 0]);
    /** Calls `move` before each 1/60 s frame for `seconds`; whether cloth is awake at the end. */
    const after = (seconds: number, move: (t: number) => void) => {
      for (let f = 1; f <= 60 * seconds; f++) {
        move(f / 60);
        world.step(1 / 60);
      }
      return world.awake;
    };
    const rest = SLEEP_AFTER + 0.1;
    expect(after(1, (t) => world.updateCollider(body, at(0.01 * Math.sin(9 * t))))).toBe(false); // idles
    expect(after(1, (t) => world.updateCollider(body, at(0.2 * t)))).toBe(true);
    expect(after(rest, () => undefined)).toBe(false);
    expect(after(1, (t) => world.updateCollider(body, at(0.2, 2 * t)))).toBe(true);
    expect(after(rest, () => undefined)).toBe(false);
    const pinAt = (t: number) => Float32Array.of(pin[0] + 0.2 * t, pin[1], pin[2]);
    expect(after(1, (t) => world.updatePins(cloth, pinAt(t)))).toBe(true);
    expect(after(rest, () => undefined)).toBe(false);
    world.removeCollider(body);
    expect(world.awake).toBe(true);
  });

  it('lets stuck crossings slide down only for a while after it lets go', () => {
    const { world, cloth } = scene();
    expect(world.slides).toBe(false);
    world.grab(cloth, 0, [0, 0, 0]);
    run(world, 0.5);
    expect(world.slides).toBe(false);
    world.release();
    expect(world.slides).toBe(true);
    run(world, UNTANGLE_SLIDE_TIME - 0.1);
    expect(world.slides).toBe(true);
    run(world, 0.2);
    expect(world.slides).toBe(false);
  });
});

describe('cloth held bunched against itself', () => {
  const pinched = async (held: number) => {
    const spec = crumpledSquare(0.8, true);
    const world = createCpuWorld();
    const cloth = world.addCloth(spec);
    const hand = await pinchSquare(world, cloth, held);
    return { world, cloth, hand };
  };

  it('falls asleep, and wakes when the hand moves', async () => {
    const { world, cloth, hand } = await pinched(SLEEP_LATEST + 0.5);
    expect(await speedOver(world, cloth, 0.25)).toBeLessThan(0.01);
    const [x, y, z] = hand;
    world.moveGrab([x + 0.05, y, z]);
    run(world, 0.1);
    expect(await speedOver(world, cloth, 0.1)).toBeGreaterThan(0.05);
  });

  it('is still pushed aside by a body', async () => {
    const { world, cloth, hand } = await pinched(SLEEP_LATEST + 0.5);
    const [x, y, z] = hand;
    const radius = 0.05;
    // A ball comes through the bunch, below the hand.
    const at = (t: number) => [x, y - 0.1, z - 0.3 + 0.3 * t] as const;
    const ball = world.addCollider({ kind: 'sphere', center: at(0), radius });
    run(world, 1, (t) => world.updateCollider(ball, { kind: 'sphere', center: at(t), radius }));
    world.step(1 / 60); // `run` moves the ball after each step
    const p = world.positions(cloth);
    const [cx, cy, cz] = at(1);
    let least = Infinity;
    for (let i = 0; i < p.length; i += 3) {
      least = Math.min(least, Math.hypot(p[i] - cx, p[i + 1] - cy, p[i + 2] - cz));
    }
    expect(least).toBeGreaterThan(radius);
  });
});

it('cloth held with no crossing stays awake in the wind', () => {
  const world = createCpuWorld();
  const cloth = world.addCloth(hangingSquare(10));
  world.grab(cloth, 5 * 11 + 5, [0, 1.5, 0.1], { radius: 0.05 });
  run(world, SLEEP_LATEST + 0.5);
  const still = world.positions(cloth);
  world.setWind({ velocity: [0, 0, 4], gustiness: 0 });
  run(world, 1);
  // A vertex 10 cm beside the hand, well within its reach.
  const o = 3 * (5 * 11 + 6);
  const blown = world.positions(cloth);
  expect(blown[o + 2] - still[o + 2]).toBeGreaterThan(0.005);
});
