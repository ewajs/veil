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

  test('sheet on a capsule that turns: same positions', async ({ page }) => {
    await openHarness(page);
    // Short: from 0.2 s on, the sheet buckles its own way for any rounding (on the CPU, moving its
    // start by 1 µm changes 0.003 mm here, and 5 mm after 0.5 s). If one side ignored that the
    // capsule turns, they would end 0.74 mm apart on average.
    const r = await page.evaluate(() =>
      window.harness!.compare('drape', 10, 1 / 60, {
        turningCapsule: { center: [0, 0.99, 0], halfLength: 0.1, radius: 0.3, angle: 0.357 },
      }),
    );
    console.log('[agreement] turning capsule 0.17 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.05);
    expect(r.meanError).toBeLessThan(1e-4);
    expect(r.maxError).toBeLessThan(1e-3);
  });

  test('sheet on a capsule that spins about its own axis: same positions', async ({ page }) => {
    await openHarness(page);
    // If one side ignored the spin, they would end 9.6 mm apart on average.
    const r = await page.evaluate(() =>
      window.harness!.compare('drape', 10, 1 / 60, {
        turningCapsule: { center: [0, 0.99, 0], halfLength: 0.1, radius: 0.3, angle: 0, spin: 0.5 },
      }),
    );
    console.log('[agreement] spinning capsule 0.17 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.05);
    expect(r.meanError).toBeLessThan(1e-4);
    expect(r.maxError).toBeLessThan(1e-3);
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

  test('skirt carried by its waist: same positions', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() =>
      window.harness!.compare('skirt', 15, 1 / 60, { movePins: [0.15, 0.05, 0.1] }),
    );
    console.log('[agreement] skirt, pins moving, 0.25 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.14);
    // As through self-contact below: contacts branch.
    expect(r.meanError).toBeLessThan(5e-4);
    expect(r.maxError).toBeLessThan(1e-2);
  });

  test('towel dragged by a soft patch around a corner: same positions', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() =>
      window.harness!.compare('rail', 20, 1 / 60, {
        drag: { vertex: 0, by: [0.1, 0.15, 0.2], radius: 0.08 },
      }),
    );
    console.log('[agreement] rail soft drag 0.33 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.1);
    // As the hard drag above: contact with the rail branches.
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

  test('flag whose back is sheltered (innerWind), short run: same positions', async ({ page }) => {
    await openHarness(page);
    // Wind from both sides in turn: the gusts' swirl strikes the front, then the back.
    const r = await page.evaluate(() =>
      window.harness!.compare('flag', 6, 1 / 60, {
        wind: { velocity: [0, 0, 4], gustiness: 0.6 },
        material: { innerWind: 0.3 },
      }),
    );
    console.log('[agreement] flag, innerWind 0.3, 0.1 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.005);
    expect(r.maxError).toBeLessThan(5e-4);
  });

  test('sheltered skirt in the demo breeze, one second: stays out of itself', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() =>
      window.harness!.compare('skirt', 60, 1 / 60, {
        wind: { velocity: [1.2, 0, 0], gustiness: 0.5 },
        crossings: true,
      }),
    );
    console.log('[agreement] sheltered skirt, 1.2 m/s, 1 s', JSON.stringify(r));
    // Measured on the CPU over 2 s: never more than 2 crossing edges.
    expect(r.gpuCrossings).toBeLessThan(10);
    expect(Math.abs(r.cpuMeanY - r.gpuMeanY)).toBeLessThan(0.01);
  });

  test('skirt in a breeze, through self-contact: same positions', async ({ page }) => {
    await openHarness(page);
    // A quarter second: the wind has pressed the front against the back, so contacts are acting.
    // The inside open to the wind (innerWind 1), as in the measurements of milestone 4: sheltered,
    // the front crumples onto the back in this strong wind and its hem crosses (see verification).
    const r = await page.evaluate(() =>
      window.harness!.compare('skirt', 15, 1 / 60, {
        wind: { velocity: [3, 0, 0], gustiness: 0.6 },
        material: { innerWind: 1 },
      }),
    );
    console.log('[agreement] skirt 0.25 s', JSON.stringify(r));
    expect(r.cpuMoved).toBeGreaterThan(0.05);
    // Contact branches, as for colliders (see the drape test), and untangling's: a hem vertex that
    // pokes through for a substep is pushed back on one side and held by contact on the other.
    // Measured: mean 0.27 mm, max 1.2 cm (before untangling: mean 0.08 mm, max 1.4 mm).
    expect(r.meanError).toBeLessThan(5e-4);
    expect(r.maxError).toBeLessThan(2e-2);
  });

  test('skirt in a breeze, one second: the GPU keeps it out of itself too', async ({ page }) => {
    await openHarness(page);
    const run = (selfCollision: boolean) =>
      page.evaluate(
        (self) =>
          window.harness!.compare('skirt', 60, 1 / 60, {
            wind: { velocity: [3, 0, 0], gustiness: 0.6 },
            selfCollision: self,
            crossings: true,
            material: { innerWind: 1 },
          }),
        selfCollision,
      );
    const on = await run(true);
    const off = await run(false);
    console.log('[agreement] skirt 1 s', JSON.stringify(on));
    console.log('[agreement] skirt 1 s, self-collision off', JSON.stringify(off));
    // Chaotic over a second, so compare what matters: how much it passes through itself.
    expect(off.gpuCrossings).toBeGreaterThan(150);
    expect(on.gpuCrossings).toBeLessThan(Math.max(40, 2 * on.cpuCrossings));
    // One frame of a chaotic, gusty second: the mean heights have differed by 0.2 to 1.4 cm while
    // the skirt swings by tens of centimeters. A GPU skirt that blew differently would be far off.
    expect(Math.abs(on.cpuMeanY - on.gpuMeanY)).toBeLessThan(0.02);
  });

  test('a patch pulled through another sheet: the GPU frees it too', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() => window.harness!.tangle(60));
    console.log('[agreement] tangled sheets 1 s', JSON.stringify(r));
    // 52 crossing edges, none on the CPU from 1/6 s on; without untangling they stay crossed.
    // Measured on the GPU: 0, and within 0.1 mm of the CPU.
    expect(r.startCrossings).toBeGreaterThan(30);
    expect(r.cpuCrossings).toBe(0);
    expect(r.gpuCrossings).toBe(0);
    // Above the lower sheet everywhere (both swing). Measured 2.8 mm on the CPU.
    expect(r.gpuLeastGap).toBeGreaterThan(0.0025);
    // Both settle into the same untangled shape (they differ while the crossing comes apart).
    expect(r.maxError).toBeLessThan(5e-3);
  });

  test('stuck vertices slide their crossings down: the GPU as the CPU', async ({ page }) => {
    await openHarness(page);
    // Three frames in, 40 vertices are stuck; a frame later, rounding sends the two their own ways.
    const [down, up] = await page.evaluate(async () => [
      await window.harness!.tangle(3, [0, -1, 0]),
      await window.harness!.tangle(3, [0, 1, 0]),
    ]);
    console.log('[agreement] straight crossing, 3 frames', JSON.stringify({ down, up }));
    // Measured within 0.002 mm, and 9 mm apart depending on which way is down.
    expect(Math.max(down.maxError, up.maxError)).toBeLessThan(2e-4);
    expect(Math.abs(down.gpuMeanZ - up.gpuMeanZ)).toBeGreaterThan(5e-4);
  });

  test('cloth bunched in a still hand falls asleep, on the GPU as on the CPU', async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(() => window.harness!.pinch(5.5));
    console.log('[agreement] pinch held 5.5 s', JSON.stringify(r));
    expect(Math.max(r.gpuHeld, r.cpuHeld)).toBeLessThan(0.01);
    expect(Math.min(r.gpuWoken, r.cpuWoken)).toBeGreaterThan(0.05);
  });
});
