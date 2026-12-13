import { describe, expect, it } from 'vitest';
import { swingEnergy } from './energy';

describe('swing energy', () => {
  it('only goes down, second by second', () => {
    const run = swingEnergy({}, 6);
    const peaks = [0, 1, 2, 3, 4, 5].map((s) =>
      Math.max(...run.total.filter(([t]) => t >= s && t < s + 1).map(([, e]) => e)),
    );
    for (let i = 1; i < peaks.length; i++) expect(peaks[i]).toBeLessThanOrEqual(peaks[i - 1]);
  });

  it('settles faster with more damping', () => {
    expect(swingEnergy({ damping: 2 }, 4).finalSpeed).toBeLessThan(
      swingEnergy({ damping: 0.05 }, 4).finalSpeed,
    );
  });
});
