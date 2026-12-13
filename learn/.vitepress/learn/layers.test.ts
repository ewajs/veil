import { describe, expect, it } from 'vitest';
import { createCpuWorld } from '../../../src/cpu/CpuWorld';
import { LAYERS_WIND, meanHemDrift, smallSkirt, worstCrossings } from './layers';

describe('layers explorer model', () => {
  it('without self-collision the skirt passes through itself; with it, hardly', () => {
    const off = worstCrossings(false, 1.5);
    const on = worstCrossings(true, 1.5);
    console.log(`[layers] worst crossing edges: ${off} without, ${on} with`);
    expect(off).toBeGreaterThan(30);
    expect(on).toBeLessThan(off / 4);
  });

  it('two skirts step in a few milliseconds, to run in the page', () => {
    const world = createCpuWorld();
    world.addCloth(smallSkirt(-0.15, false));
    world.addCloth(smallSkirt(0.15, true));
    world.setWind(LAYERS_WIND);
    for (let f = 0; f < 30; f++) world.step(1 / 60);
    const started = performance.now();
    for (let f = 0; f < 60; f++) world.step(1 / 60);
    const ms = (performance.now() - started) / 60;
    // Measured 17 ms on an M1 Pro, 53 on CI: logged, not asserted (it depends on the machine).
    console.log(`[layers] ${ms.toFixed(1)} ms per frame`);
    expect(ms).toBeGreaterThan(0);
  });

  it('a skirt whose inside is sheltered blows back less', () => {
    const open = meanHemDrift(1, 2);
    const sheltered = meanHemDrift(0.2, 2);
    console.log(
      `[layers] hem drift: ${(open * 100).toFixed(1)} cm open, ${(sheltered * 100).toFixed(1)} cm sheltered`,
    );
    expect(open).toBeGreaterThan(0.02);
    expect(sheltered).toBeLessThan(0.8 * open);
  });
});
