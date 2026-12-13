import { expect, openHarness, test } from './fixtures';

/**
 * The GPU world must agree with the CPU reference. Both run the same passes in the same order on the
 * same float32 data; only rounding differs (the CPU computes in float64 between stores, the GPU may
 * fuse multiply-adds), so positions should agree to well under a millimeter after a second.
 */
test('GPU agrees with the CPU reference in free fall', async ({ page }) => {
  await openHarness(page);
  const result = await page.evaluate(() => window.harness!.compare('square', 60, 1 / 60));
  test.info().annotations.push({ type: 'agreement', description: JSON.stringify(result) });
  expect(result.cpuMeanY).toBeLessThan(1.4 - 4); // it really fell (about 4.9 m in a second)
  expect(result.maxError).toBeLessThan(1e-4);
});
