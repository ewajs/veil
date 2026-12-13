import { test as base, expect, type Page } from '@playwright/test';

/**
 * Console messages any test may produce. Chrome logs this GPU stall when Playwright reads pixels
 * back for a screenshot; it is caused by the test, not the page.
 */
const ALWAYS_ALLOWED: readonly RegExp[] = [/GPU stall due to ReadPixels/];

interface Fixtures {
  /** One pattern of console errors or warnings this test expects; anything else fails it. */
  allowConsole: RegExp | null;
  /** Fails the test on any unexpected console error or warning, page error or failed request. */
  consoleGuard: void;
}

/**
 * Every test fails on an unexpected console error or warning, page error or HTTP error. A test that
 * causes one on purpose names it with `test.use({ allowConsole: /.../ })`.
 */
export const test = base.extend<Fixtures>({
  allowConsole: [null, { option: true }],
  consoleGuard: [
    async ({ page, allowConsole }, use) => {
      const problems: string[] = [];
      const allowed = (text: string) =>
        [...ALWAYS_ALLOWED, ...(allowConsole ? [allowConsole] : [])].some((p) => p.test(text));
      page.on('console', (msg) => {
        if ((msg.type() === 'error' || msg.type() === 'warning') && !allowed(msg.text())) {
          problems.push(`[console.${msg.type()}] ${msg.text()}`);
        }
      });
      page.on('pageerror', (err) => problems.push(`[pageerror] ${err.message}`));
      page.on('response', (res) => {
        if (res.status() >= 400) problems.push(`[http ${res.status()}] ${res.url()}`);
      });
      await use();
      expect(problems, 'unexpected console output').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect, type Page };

/** Opens the test harness page and waits until `window.harness` is ready. */
export async function openHarness(page: Page): Promise<void> {
  await page.goto('harness.html');
  await page.waitForFunction(() => window.harness !== undefined);
}

/** Opens the demo on `scene` with `?debug` and waits until it has rendered `frames` frames. */
export async function openDemo(page: Page, scene: string, frames = 30): Promise<void> {
  await page.goto(`?scene=${scene}&debug`);
  await expect(page.locator('#status')).toBeEmpty();
  await page.waitForFunction((n) => (window.veil?.frames ?? 0) >= n, frames);
}
