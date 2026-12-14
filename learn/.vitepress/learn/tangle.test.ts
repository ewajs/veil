import { describe, expect, it } from 'vitest';
import { crossingsAfter } from './tangle';

describe('tangle explorer', () => {
  it('comes apart with untangling', () => {
    const [start, end] = crossingsAfter(true, 1);
    expect(start).toBeGreaterThan(10);
    expect(end).toBe(0);
  });

  it('stays crossed without it', () => {
    const [start, end] = crossingsAfter(false, 1);
    expect(end).toBeGreaterThan(start / 2);
  });
});
