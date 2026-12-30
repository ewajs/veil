import { describe, expect, it } from 'vitest';
import { affordableSubsteps, planSubsteps } from './schedule';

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

describe('affordableSubsteps', () => {
  const plan = (frame: number, ms: number) =>
    planSubsteps(frame, 1 / 600, 1 / 30, affordableSubsteps(frame, 1 / 600, ms));

  it('leaves a page alone that is slow for another reason', () => {
    // 30 frames a second to save power, with 0.7 ms substeps: all 20 fit.
    expect(plan(1 / 30, 0.7).count).toBe(20);
  });

  it("cuts a frame the solver slows down short, to no less than a 60 Hz frame's substeps", () => {
    const slow = plan(1 / 34, 1.5); // a heap of cloth on an iPhone 15 Pro
    expect(slow.count).toBe(11);
    expect(slow.dt).toBe(planSubsteps(1 / 34, 1 / 600, 1 / 30).dt); // as short as ever
    expect(plan(1 / 34, 5).count).toBe(10);
    expect(plan(1 / 120, 5).count).toBe(5);
  });

  it('breaks the spiral: a frame settles well under the clamp', () => {
    // Each frame lasts what the one before cost: 1.5 ms per substep and 3 ms to draw.
    const settle = (limit: (frame: number) => number) => {
      let frame = 1 / 30;
      let speed = 1;
      for (let i = 0; i < 100; i++) {
        const { count, dt } = planSubsteps(frame, 1 / 600, 1 / 30, limit(frame));
        const next = Math.max(1 / 60, (1.5 * count + 3) / 1000);
        speed = (count * dt) / next;
        frame = next;
      }
      return { fps: 1 / frame, speed };
    };
    const free = settle(() => Infinity);
    expect(free.fps).toBeLessThan(34);
    const cut = settle((frame) => affordableSubsteps(frame, 1 / 600, 1.5));
    expect(cut.fps).toBeGreaterThan(50);
    expect(cut.speed).toBeGreaterThan(0.85); // of real time
  });
});
