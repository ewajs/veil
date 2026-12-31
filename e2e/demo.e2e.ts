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

test('a cloth pulled off the ball comes to rest on the floor', async ({ page }) => {
  await page.goto('?scene=drape&debug');
  await page.waitForFunction(() => (window.veil?.frames ?? 0) > 90);
  const speed = await page.evaluate(async () => {
    const { world, cloth } = window.veil!;
    const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
    /** Calls `each` every frame for `seconds`, with the share of them gone by. */
    const during = async (seconds: number, each: (share: number) => unknown) => {
      const start = await frame();
      for (let share = 0; share < 1;) {
        share = Math.min(1, ((await frame()) - start) / 1000 / seconds);
        await each(share);
      }
    };
    // Its side, 1 m out and down in half a second, then let go.
    const p = await world.readPositions(cloth);
    let v = 0;
    for (let i = 0; i < p.length / 3; i++) if (p[3 * i] > p[3 * v]) v = i;
    const [x, y, z] = p.subarray(3 * v, 3 * v + 3);
    world.grab(cloth, v, [x, y, z], { radius: 0.05 });
    await during(0.5, (s) => world.moveGrab([x + 0.9 * s, y - 0.2 * s, z]));
    world.release();
    await during(1.5, () => undefined);
    // How far its vertices travel in the next half second.
    let before = (await world.readPositions(cloth)).slice();
    let path = 0;
    await during(0.5, async () => {
      const after = (await world.readPositions(cloth)).slice();
      for (let i = 0; i < after.length; i += 3) {
        path += Math.hypot(
          after[i] - before[i],
          after[i + 1] - before[i + 1],
          after[i + 2] - before[i + 2],
        );
      }
      before = after;
    });
    return path / (before.length / 3) / 0.5;
  });
  console.log('[demo] speed 1.5 to 2 s after letting go, m/s', speed.toFixed(4));
  // Measured 0.01 m/s; 0.36 before pressed cloth stopped untangling.
  expect(speed).toBeLessThan(0.05);
  await page.screenshot({ path: 'test-report/drape-dropped.png' });
});
