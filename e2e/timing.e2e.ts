import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, openHarness, test } from './fixtures';

/**
 * GPU cost per frame, solving color by color (the real solver) against one dispatch per constraint
 * kind (the floor a Jacobi solver could reach, since it needs no colors but does more work per
 * dispatch), both without self-collision; and the real solver with self-collision. Results go to test-report/timing.json and docs/verification.md.
 */
test('GPU frame cost: colors against one dispatch per kind', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  const rows = await page.evaluate(() => window.harness!.timing([20, 40, 80, 160], 240));
  for (const r of rows) console.log('[timing]', JSON.stringify(r));
  mkdirSync('test-report', { recursive: true });
  writeFileSync('test-report/timing.json', JSON.stringify(rows, null, 2));
  // A 40 × 40 cloth must leave most of a 60 Hz frame for rendering, with self-collision too.
  expect(rows.find((r) => r.cells === 40)!.coloredMs).toBeLessThan(8);
  expect(rows.find((r) => r.cells === 40)!.selfMs).toBeLessThan(8);
  // Timestamp queries (Chrome offers them on Apple GPUs): measured, and of the clock's order. A pass
  // can last longer than the frame's share of the clock, as frames overlap on the GPU (measured 2.2
  // against 1.6 ms at 441 vertices), so this is no tighter.
  for (const r of rows) {
    expect(r.coloredGpuMs).not.toBeNull();
    expect(r.coloredGpuMs!).toBeGreaterThan(0);
    expect(r.coloredGpuMs!).toBeLessThan(3 * r.coloredMs);
    expect(r.selfGpuMs!).toBeLessThan(3 * r.selfMs);
  }
});

/**
 * A consumer's cloth arrives as plain arrays (Cloth dumps its garments as JSON): the harness times
 * it and follows its worst stretch. Here a 30 × 30 square hanging from its top corners.
 */
test('a cloth given as plain arrays: timed, and its stretch followed', async ({ page }) => {
  await openHarness(page);
  const cells = 30;
  const positions: number[] = [];
  for (let j = 0; j <= cells; j++) {
    for (let i = 0; i <= cells; i++) positions.push(i / cells - 0.5, 0.5 + j / cells, 0);
  }
  const triangles: number[] = [];
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * (cells + 1) + i;
      triangles.push(a, a + 1, a + cells + 1, a + 1, a + cells + 2, a + cells + 1);
    }
  }
  const spec = { positions, triangles, pinned: [cells * (cells + 1), (cells + 1) ** 2 - 1] };
  const wind = { velocity: [0, 0, 2] as [number, number, number], gustiness: 0.5 };
  const time = await page.evaluate(([s, w]) => window.harness!.timeCloth(s, 60, {}, w), [
    spec,
    wind,
  ] as const);
  const stretch = await page.evaluate(([s, w]) => window.harness!.stretchCloth(s, 1, {}, [w]), [
    spec,
    wind,
  ] as const);
  console.log('[timing] plain square', JSON.stringify(time), JSON.stringify(stretch));
  expect(time.ms).toBeGreaterThan(0);
  expect(time.crossings).toBe(0);
  // Hanging from two corners stretches it near the pins, within reason (long-range attachments).
  expect(stretch.worst).toBeGreaterThan(1);
  expect(stretch.worst).toBeLessThan(1.5);
});
