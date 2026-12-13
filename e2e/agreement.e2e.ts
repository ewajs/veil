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
      window.harness!.compare('flag', 6, 1 / 60, {
        wind: { velocity: [0, 0, 4], gustiness: 0.6 },
      }),
    );
    console.log('[agreement] flag 0.1 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.005);
    expect(r.maxError).toBeLessThan(5e-4);
  });

  test('drape over a sphere, through contact: same positions', async ({ page }) => {
    await openHarness(page);
    // 0.35 s: the cloth has fallen onto the ball and the floor collider is in the list too.
    const r = await page.evaluate(() => window.harness!.compare('drape', 21, 1 / 60));
    console.log('[agreement] drape 0.35 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.1);
    // Contact is a branch (in or out; friction sticks or slides), so a rounding difference can send
    // one vertex down the other branch: the odd vertex differs by millimeters while the cloth as a
    // whole agrees to a tenth of one (measured on M1 Pro: max 3.8 mm, mean 0.1 mm).
    expect(r.meanError).toBeLessThan(5e-4);
    expect(r.maxError).toBeLessThan(1e-2);
  });

  test('towel on a rail, dragged by a corner: same positions', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() =>
      window.harness!.compare('rail', 20, 1 / 60, { drag: { vertex: 0, by: [0.1, 0.15, 0.2] } }),
    );
    console.log('[agreement] rail drag 0.33 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.1);
    expect(r.meanError).toBeLessThan(5e-4);
    expect(r.maxError).toBeLessThan(1e-2);
  });

  test('flag with stiffer, multi-pass bending, short run: same positions', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() =>
      window.harness!.compare('flag', 6, 1 / 60, {
        world: { bendIterations: 3 },
        bendScale: 20,
        wind: { velocity: [0, 0, 4], gustiness: 0.6 },
      }),
    );
    console.log('[agreement] flag, 3 bending passes, 20× bending, 0.1 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.005);
    expect(r.maxError).toBeLessThan(5e-4);
  });
});
