import { describe, expect, it } from 'vitest';
import { oscillate, stableStepLimit } from './oscillator';
import { niceTicks } from './plot';

describe('oscillator', () => {
  it('gains energy every step with explicit Euler', () => {
    const run = oscillate('explicit', 40, 0.01, 5);
    const last = run.energy[run.energy.length - 1][1];
    expect(last).toBeGreaterThan(1.5);
  });

  it('keeps energy bounded with semi-implicit Euler', () => {
    const run = oscillate('semi-implicit', 40, 0.01, 20);
    for (const [, e] of run.energy) expect(e).toBeLessThan(1.1);
  });

  it('blows up past the stable step limit', () => {
    const k = 400;
    const h = stableStepLimit(k) * 1.05;
    const run = oscillate('semi-implicit', k, h, 3);
    expect(Math.abs(run.position[run.position.length - 1][1])).toBeGreaterThan(10);
  });
});

describe('niceTicks', () => {
  it('picks round steps covering the range', () => {
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(-3, 7, 5)).toEqual([-2, 0, 2, 4, 6]);
  });
});
