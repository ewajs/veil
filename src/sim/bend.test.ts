import { describe, expect, it } from 'vitest';
import { dihedralAngle } from './bend';

/** A hinge folded by `fold` radians along the x axis, with some wobble to avoid special cases. */
function hinge(fold: number): Float64Array {
  return Float64Array.from([
    0,
    0,
    0, // p0
    1,
    0.05,
    0, // p1
    0.4,
    0.9,
    0.02, // p2, triangle A
    0.6,
    -0.8 * Math.cos(fold),
    0.8 * Math.sin(fold), // p3, triangle B
  ]);
}

describe('dihedralAngle', () => {
  it('is zero when flat and grows with the fold', () => {
    expect(Math.abs(dihedralAngle(hinge(0), 3, 0, 1, 2, 3))).toBeLessThan(0.05);
    const a = dihedralAngle(hinge(0.5), 3, 0, 1, 2, 3);
    const b = dihedralAngle(hinge(1.0), 3, 0, 1, 2, 3);
    expect(Math.abs(b)).toBeGreaterThan(Math.abs(a));
    expect(Math.sign(a)).toBe(Math.sign(b));
  });

  it('has the gradient finite differences give', () => {
    for (const fold of [0, 0.3, -1.2, 2.5]) {
      const p = hinge(fold);
      const g = new Float64Array(12);
      dihedralAngle(p, 3, 0, 1, 2, 3, g);
      const h = 1e-6;
      for (let i = 0; i < 12; i++) {
        const q = p.slice();
        q[i] += h;
        const up = dihedralAngle(q, 3, 0, 1, 2, 3);
        q[i] -= 2 * h;
        const down = dihedralAngle(q, 3, 0, 1, 2, 3);
        expect(g[i]).toBeCloseTo((up - down) / (2 * h), 5);
      }
    }
  });

  it('does not change when the whole stencil moves', () => {
    const g = new Float64Array(12);
    dihedralAngle(hinge(0.7), 3, 0, 1, 2, 3, g);
    for (let axis = 0; axis < 3; axis++) {
      expect(g[axis] + g[3 + axis] + g[6 + axis] + g[9 + axis]).toBeCloseTo(0, 10);
    }
  });
});
