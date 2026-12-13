import { describe, expect, it } from 'vitest';
import { planSubsteps } from './schedule';

describe('planSubsteps', () => {
  it('covers the frame exactly with substeps no longer than the target', () => {
    for (const frame of [1 / 144, 1 / 120, 1 / 60, 1 / 45, 1 / 31]) {
      const plan = planSubsteps(frame, 1 / 600, 1 / 30);
      expect(plan.count * plan.dt).toBeCloseTo(frame, 12);
      expect(plan.dt).toBeLessThanOrEqual(1 / 600 + 1e-12);
    }
  });

  it('runs exactly ten substeps of 1/600 s at 60 Hz', () => {
    expect(planSubsteps(1 / 60, 1 / 600, 1 / 30).count).toBe(10);
  });

  it('clamps long frames', () => {
    const plan = planSubsteps(0.5, 1 / 600, 1 / 30);
    expect(plan.count * plan.dt).toBeCloseTo(1 / 30, 12);
  });

  it('skips empty and invalid frames', () => {
    for (const frame of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(planSubsteps(frame, 1 / 600, 1 / 30).count).toBe(0);
    }
  });
});
