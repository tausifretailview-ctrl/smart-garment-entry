import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * The Dashboard redrew itself without end (Dec 2026): it redrew on every query-cache event of its
 * stats queries, and each redraw sends such an event ("observerOptionsUpdated"), about 100 redraws a
 * second, the PC fully busy while the Dashboard was open (also behind the school pages, which open
 * the Dashboard for a shop without them).
 */

const COUNT_COMMITS = `(() => {
  window.__commits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject() { return 1; },
    onCommitFiberRoot() { window.__commits += 1; }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {},
  };
})();`;

const commits = (page: Page) => page.evaluate(() => (window as unknown as { __commits: number }).__commits);

test("Dashboard at rest does not redraw itself", async ({ page, backend: _backend }) => {
  test.setTimeout(120_000);
  await page.addInitScript(COUNT_COMMITS);
  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(page.getByText("Dashboard").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(8_000);

  const before = await commits(page);
  await page.waitForTimeout(3_000);
  expect(await commits(page)).toBeLessThan(before + 30);
});
