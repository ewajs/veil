import { describe, expect, it } from 'vitest';
import { slideDistance } from './contact';
import { settledStretch } from './holding';
import { project, unproject, type View } from './draw';

const ANGLE = (25 * Math.PI) / 180; // tan 25° ≈ 0.47

describe('cloth on a slope', () => {
  it('slides when friction is below the tangent of the slope', () => {
    expect(slideDistance(ANGLE, 0.3, 1)).toBeGreaterThan(0.3);
  });
  it('holds when friction is above it', () => {
    expect(Math.abs(slideDistance(ANGLE, 0.6, 1))).toBeLessThan(0.01);
  });
});

describe('long-range attachments', () => {
  it('keep a cloth hanging by its corners from stretching', () => {
    const off = settledStretch(false, 3);
    const on = settledStretch(true, 3);
    console.log('[learn] corner hang max stretch: off', off.toFixed(3), 'on', on.toFixed(3));
    expect(off).toBeGreaterThan(1.1);
    expect(on).toBeLessThan(1.05);
  });
});

describe('unproject', () => {
  it('inverts project at the given depth, for every view', () => {
    const p: [number, number, number] = [0.3, 1.2, -0.4];
    for (const view of ['front', 'side', 'top', 'oblique'] as View[]) {
      const [sx, sy] = project(view, ...p);
      const q = unproject(view, sx, sy, p);
      for (let i = 0; i < 3; i++) expect(q[i]).toBeCloseTo(p[i], 9);
    }
  });
});
