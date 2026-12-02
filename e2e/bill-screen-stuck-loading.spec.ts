import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Return / Sale Bill sometimes stayed on "Loading bill screen…" after a reload (Dec 2026):
 * the screen's file download stalled and the splash had no way out. Now the splash shows
 * "taking longer… Reload app" after 10 s, and the app reloads itself once after 25 s.
 */
test("a bill screen whose file never arrives: Reload app after 10 s, one automatic reload after 25 s", async ({ page, backend: _backend }) => {
  test.setTimeout(120_000);
  // Hold the Sale Return screen's file forever (a stalled download).
  await page.route(/\/src\/pages\/SaleReturnEntry\.tsx/, () => new Promise(() => {}));
  let loads = 0;
  page.on("load", () => (loads += 1));

  await page.goto(`/${E2E_ORG_SLUG}/sale-return-entry`);
  await expect(page.getByText("Loading bill screen…").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Reload app" }).first()).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: test.info().outputPath("bill-screen-stuck.png") });
  const before = loads;
  // Reloads itself once…
  await expect.poll(() => loads, { timeout: 40_000 }).toBeGreaterThan(before);
  // …and not again (no reload loop).
  const after = loads;
  await page.waitForTimeout(30_000);
  expect(loads).toBe(after);
});
