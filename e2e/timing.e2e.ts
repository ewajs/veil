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
