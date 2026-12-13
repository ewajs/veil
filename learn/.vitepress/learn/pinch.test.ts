import { describe, expect, it } from 'vitest';
import { pinchLags, PinchHand, PINCH_TIMES } from './pinch';

describe('pinch explorer model', () => {
  it('pinches the left sheet, then the right, with rests between', () => {
    expect(PinchHand.sheetAt(0.2)).toBe(-1);
    expect(PinchHand.sheetAt(PINCH_TIMES.grab + 0.1)).toBe(0);
    expect(PinchHand.sheetAt(PINCH_TIMES.release + 0.1)).toBe(-1);
    expect(PinchHand.sheetAt(PINCH_TIMES.end + PINCH_TIMES.grab + 0.1)).toBe(1);
  });

  it('a held patch leaves no tent where one held vertex does', () => {
    const [hard, soft] = pinchLags(0.05);
    console.log(
      `[pinch] tent lag: ${(hard * 100).toFixed(1)} cm one vertex, ${(soft * 100).toFixed(1)} cm patch`,
    );
    expect(hard).toBeGreaterThan(0.005);
    expect(soft).toBeLessThan(hard / 2);
  });
});
