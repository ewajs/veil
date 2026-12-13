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
});
