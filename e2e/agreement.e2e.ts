import { expect, openHarness, test } from './fixtures';

/**
 * The GPU world must agree with the CPU reference. Both run the same passes in the same order on the
 * same float32 data, and within a color the order of constraints doesn't matter, so only rounding
 * differs (the CPU computes in float64 between stores; the GPU may fuse multiply-adds and uses its
 * own sin). Over a short run positions agree to a fraction of a millimeter. Over seconds, tiny
 * differences grow the way they do in any chaotic motion, so long runs compare the overall shape.
 */
test.describe('GPU agrees with the CPU reference', () => {
  test('hanging square, short run: same positions', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() => window.harness!.compare('square', 6, 1 / 60));
    console.log('[agreement] square 0.1 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.005); // it really moved
    expect(r.maxError).toBeLessThan(2e-4);
  });

  test('hanging square, two seconds: same shape', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() => window.harness!.compare('square', 120, 1 / 60));
    console.log('[agreement] square 2 s', JSON.stringify(r));
    expect(Math.abs(r.cpuMeanY - r.gpuMeanY)).toBeLessThan(0.01);
    expect(r.meanError).toBeLessThan(0.03);
  });

  test('flag in a gusty wind, short run: same positions', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() =>
      window.harness!.compare('flag', 6, 1 / 60, {}, { velocity: [0, 0, 4], gustiness: 0.6 }),
    );
    console.log('[agreement] flag 0.1 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.005);
    expect(r.maxError).toBeLessThan(5e-4);
  });
});
