import { expect, openDemo, test } from './fixtures';

for (const scene of ['square', 'flag', 'drape', 'rail', 'skirt']) {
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

test('dragging the cloth with the mouse moves it, and letting go drops it', async ({ page }) => {
  await openDemo(page, 'square', 90);
  // The hanging square's hem middle: its grid is 40 × 40, so vertex 20.
  const hem = 20;
  const yOf = async () =>
    (await page.evaluate(() => window.veil!.world.readPositions(window.veil!.cloth)))[3 * hem + 1];
  const start = await page.evaluate((v) => window.veil!.screen(v), hem);
  expect(start).not.toBeNull();
  const [x, y] = start!;
  const before = await yOf();
  await page.mouse.move(x, y);
  await page.mouse.down();
  expect(await page.evaluate(() => window.veil!.dragging)).toBe(true);
  for (let i = 1; i <= 10; i++) await page.mouse.move(x, y - 15 * i);
  await page.waitForFunction(
    (n) => window.veil!.frames > n + 20,
    await page.evaluate(() => window.veil!.frames),
  );
  const lifted = await yOf();
  await page.screenshot({ path: 'test-report/demo-drag.png' });
  expect(lifted).toBeGreaterThan(before + 0.1);
  await page.mouse.up();
  expect(await page.evaluate(() => window.veil!.dragging)).toBe(false);
  await page.waitForFunction(
    (n) => window.veil!.frames > n + 90,
    await page.evaluate(() => window.veil!.frames),
  );
  expect(await yOf()).toBeLessThan(lifted - 0.05);
});
