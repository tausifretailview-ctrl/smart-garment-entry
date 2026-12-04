import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * POS redrew itself without end (Dec 2026): every render gave the header a new Estimate print
 * handler, and registering it redrew POS again (~175 redraws a second, also while POS sat
 * hidden in a window tab). The busy screen starved other screens: Sale Bill opened after POS
 * stayed on "Loading bill screen…" until the app reloaded itself at 25 s.
 */

// Counts React commits (redraws) through the hook React calls after each one.
const COUNT_COMMITS = `(() => {
  window.__commits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject() { return 1; },
    onCommitFiberRoot() { window.__commits += 1; }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {},
  };
})();`;

const commits = (page: Page) => page.evaluate(() => (window as unknown as { __commits: number }).__commits);
const goInApp = (page: Page, path: string) =>
  page.evaluate((p) => {
    history.pushState({}, "", p);
    dispatchEvent(new PopStateEvent("popstate", { state: {} }));
  }, path);

test("POS at rest does not redraw itself, and Sale Bill opens after POS", async ({ page, backend: _backend }) => {
  test.setTimeout(120_000);
  await page.addInitScript(COUNT_COMMITS);

  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  await expect(page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(3_000);

  // Open and idle: the wall clock ticks once a second; a loop made hundreds of redraws.
  const before = await commits(page);
  await page.waitForTimeout(3_000);
  expect(await commits(page)).toBeLessThan(before + 30);

  // POS → Dashboard → Sale Bill (POS stays open, hidden in its window tab).
  await goInApp(page, `/${E2E_ORG_SLUG}`);
  await page.waitForTimeout(2_000);
  await goInApp(page, `/${E2E_ORG_SLUG}/sales-invoice`);
  await expect(page.getByPlaceholder("Scan barcode...").filter({ visible: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Loading bill screen…")).toHaveCount(0);

  const hiddenBefore = await commits(page);
  await page.waitForTimeout(3_000);
  expect(await commits(page)).toBeLessThan(hiddenBefore + 30);
});
