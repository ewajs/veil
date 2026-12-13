import { expect, openDemo, test } from './fixtures';

for (const scene of ['square', 'flag', 'drape']) {
  test(`renders the ${scene} scene on WebGPU`, async ({ page }) => {
    await openDemo(page, scene, 60);
    await expect.poll(() => page.evaluate(() => window.veil?.fps ?? 0)).toBeGreaterThan(20);
    const stats = await page.evaluate(() => window.veil!.world.stats);
    expect(stats.substeps).toBeGreaterThan(0);
    await page.screenshot({ path: `test-report/demo-${scene}.png` });
  });
}

test('switching scenes keeps rendering', async ({ page }) => {
  await openDemo(page, 'square');
  const select = page.locator('.lil-gui select');
  await select.selectOption({ label: 'Flag' });
  await expect.poll(() => page.evaluate(() => window.veil?.scene)).toBe('flag');
  const before = await page.evaluate(() => window.veil!.frames);
  await page.waitForFunction((n) => window.veil!.frames > n + 30, before);
  expect(page.url()).toContain('scene=flag');
});
