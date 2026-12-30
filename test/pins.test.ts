/** Moving pins (`updatePins`), on the CPU reference: a cloth carried by what holds it. */
import { describe, expect, it } from 'vitest';
import { createCpuWorld, type CpuWorld } from '../src/cpu/CpuWorld';
import type { ClothHandle, ClothSpec } from '../src/types';
import { hangingSquare, meanSpeed, run, tube } from './scenes';

const FRAME = 1 / 60;

/** The rest positions of a spec's pins, moved by `by`. */
function pinsAt(spec: ClothSpec, by: readonly [number, number, number]): Float32Array {
  return Float32Array.from(
    [...spec.pinned!].flatMap((v) => by.map((d, a) => spec.positions[3 * v + a] + d)),
  );
}

/** The current positions of a spec's pins. */
function pinsNow(spec: ClothSpec, world: CpuWorld, cloth: ClothHandle): Float32Array {
  const p = world.positions(cloth);
  return Float32Array.from([...spec.pinned!].flatMap((v) => [...p.subarray(3 * v, 3 * v + 3)]));
}

/** A skirt held all around its waist. */
function skirt(): ClothSpec {
  const around = 24;
  const t = tube(0.15, 0.4, around, 12, 1);
  return { ...t, pinned: Uint32Array.from({ length: around }, (_, i) => i) };
}

describe('moving pins', () => {
  it('puts the pins exactly where asked, at the speed they were moved', () => {
    const spec = hangingSquare(8);
    const world = createCpuWorld();
    const cloth = world.addCloth(spec);
    const goal = pinsAt(spec, [0.02, 0.01, -0.03]);
    world.updatePins(cloth, goal);
    world.step(FRAME);
    expect(pinsNow(spec, world, cloth)).toEqual(goal);
    const pin = 3 * spec.pinned![0];
    const v = world.velocities(cloth);
    // Float32 positions a substep apart give the speed to about 1e-4 m/s.
    expect(v[pin]).toBeCloseTo(0.02 / FRAME, 2);
    expect(v[pin + 2]).toBeCloseTo(-0.03 / FRAME, 2);
    // Not moved again: they stay, at rest.
    world.step(FRAME);
    expect(pinsNow(spec, world, cloth)).toEqual(goal);
    expect(world.velocities(cloth)[pin]).toBe(0);
  });

  it('carries a skirt: it lags, swings, comes along unstretched, and settles', () => {
    const spec = skirt();
    const world = createCpuWorld();
    const cloth = world.addCloth(spec);
    run(world, 1);
    const meanX = () => {
      const p = world.positions(cloth);
      let x = 0;
      for (let i = 0; i < p.length; i += 3) x += p[i];
      return x / (p.length / 3);
    };
    const start = meanX();
    // Half a meter sideways in half a second, starting and stopping gently.
    let lag = 0;
    for (let f = 1; f <= 30; f++) {
      const x = 0.25 * (1 - Math.cos((Math.PI * f) / 30));
      world.updatePins(cloth, pinsAt(spec, [x, 0, 0]));
      world.step(FRAME);
      lag = Math.max(lag, x - (meanX() - start));
      // The leash follows the pins: nothing below the waist gets farther than the cloth is long.
      const p = world.positions(cloth);
      for (let i = 1; i < p.length; i += 3) expect(p[i]).toBeGreaterThan(1 - 0.4 * 1.06);
    }
    expect(lag).toBeGreaterThan(0.02);
    run(world, 6);
    expect(meanX() - start).toBeCloseTo(0.5, 2);
    expect(meanSpeed(world.velocities(cloth))).toBeLessThan(0.01);
  });

  it('moves each cloth by its own pins', () => {
    const spec = hangingSquare(6);
    const world = createCpuWorld();
    const first = world.addCloth(spec);
    const second = world.addCloth(spec);
    const goal = pinsAt(spec, [0, 0, 0.05]);
    world.updatePins(second, goal);
    world.step(FRAME);
    expect(pinsNow(spec, world, first)).toEqual(pinsAt(spec, [0, 0, 0]));
    expect(pinsNow(spec, world, second)).toEqual(goal);
    // Where they are survives a change of layout, and they still move.
    world.removeCloth(first);
    world.step(FRAME);
    expect(pinsNow(spec, world, second)).toEqual(goal);
    world.updatePins(second, pinsAt(spec, [0, 0, 0.1]));
    world.step(FRAME);
    expect(pinsNow(spec, world, second)).toEqual(pinsAt(spec, [0, 0, 0.1]));
  });

  it('the hand wins over a grabbed pin, which carries on from where it was left', () => {
    const spec = hangingSquare(8, {}, 'corners');
    const world = createCpuWorld();
    const cloth = world.addCloth(spec);
    const [left, right] = [3 * spec.pinned![0], 3 * spec.pinned![1]];
    world.grab(cloth, spec.pinned![0], [-0.4, 1.8, 0]);
    world.updatePins(cloth, pinsAt(spec, [0, 0, 0.1]));
    world.step(FRAME);
    let p = world.positions(cloth);
    expect(p[left + 1]).toBeCloseTo(1.8, 6);
    expect(p[right + 2]).toBeCloseTo(0.1, 6);
    world.release();
    world.step(FRAME);
    p = world.positions(cloth);
    expect(p[left + 1]).toBeCloseTo(1.8, 6);
    world.updatePins(cloth, pinsAt(spec, [0, 0, 0.1]));
    world.step(FRAME);
    expect(pinsNow(spec, world, cloth)).toEqual(pinsAt(spec, [0, 0, 0.1]));
  });

  it('reset puts them back, and it checks its input', () => {
    const spec = hangingSquare(6);
    const world = createCpuWorld();
    const cloth = world.addCloth(spec);
    world.updatePins(cloth, pinsAt(spec, [0.1, 0, 0]));
    world.step(FRAME);
    world.reset(cloth);
    world.step(FRAME);
    expect(pinsNow(spec, world, cloth)).toEqual(pinsAt(spec, [0, 0, 0]));
    expect(() => world.updatePins(cloth, new Float32Array(3))).toThrow(/pins/);
    const bad = pinsAt(spec, [0, 0, 0]);
    bad[4] = Number.NaN;
    expect(() => world.updatePins(cloth, bad)).toThrow(/finite/);
    expect(() => world.updatePins({ id: 99 }, bad)).toThrow(/unknown cloth/);
  });
});
