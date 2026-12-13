import { describe, expect, it } from 'vitest';
import { createCpuWorld } from '../../../src/cpu/CpuWorld';
import { project } from './draw';
import { cantileverStrip, flag, hangingCloth, hemHeight, lowestPoint, STRIP } from './scenes';

describe('explorer scenes', () => {
  it('hang a cloth with its top at 1.5 m and its hem below', () => {
    const spec = hangingCloth(10, 0.6, 0, {});
    expect(hemHeight(spec, spec.positions)).toBeCloseTo(0.9, 6);
    expect(spec.pinned).toHaveLength(11);
  });

  it('clamp the cantilever over the same length at every resolution', () => {
    for (const cells of [6, 12, 24]) {
      const spec = cantileverStrip(cells, {});
      const columns = new Set<number>();
      for (const v of spec.pinned!) columns.add(Math.round(spec.positions[3 * v] * 1e6));
      expect(Math.max(...columns) / 1e6).toBeCloseTo(STRIP.clamp, 6);
    }
  });

  it('hold the flag along its pole', () => {
    const spec = flag(12, 8, {});
    for (const v of spec.pinned!) expect(spec.positions[3 * v]).toBeCloseTo(0, 6);
  });

  it('run on the CPU solver', () => {
    const world = createCpuWorld();
    const spec = cantileverStrip(10, {});
    const cloth = world.addCloth(spec);
    for (let f = 0; f < 30; f++) world.step(1 / 60);
    expect(lowestPoint(world.positions(cloth))).toBeLessThan(1);
  });

  it('project views with depth growing towards the viewer', () => {
    expect(project('front', 1, 2, 3)).toEqual([1, 2, 3]);
    expect(project('side', 1, 2, 3)).toEqual([3, 2, -1]);
    expect(project('top', 1, 2, 3)).toEqual([1, -3, 2]);
  });
});
