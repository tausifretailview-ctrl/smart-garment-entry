import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Entry screens that redrew themselves without end while open and idle (Dec 2026, the PC fully
 * busy): Purchase Return set a new empty search list on every render; POS Delivery Challan gave
 * the header new button handlers on every render, and each registration redrew it again.
 */

const COUNT_COMMITS = `(() => {
  window.__commits = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject() { return 1; },
    onCommitFiberRoot() { window.__commits += 1; }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {},
  };
})();`;

const commits = (page: Page) => page.evaluate(() => (window as unknown as { __commits: number }).__commits);

for (const screen of ["purchase-return-entry", "pos-delivery-challan"]) {
  test(`${screen} at rest does not redraw itself`, async ({ page, backend: _backend }) => {
    test.setTimeout(120_000);
    await page.addInitScript(COUNT_COMMITS);
    await page.goto(`/${E2E_ORG_SLUG}/${screen}`);
    await expect(page.getByText("Loading bill screen…")).toHaveCount(0, { timeout: 60_000 });
    await page.waitForTimeout(8_000);

    const before = await commits(page);
    await page.waitForTimeout(3_000);
    expect(await commits(page)).toBeLessThan(before + 30);
  });
}
