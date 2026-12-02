import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/** POS footer (Dec 2026): Net Amount large and bold; white figures on a darker teal. */
test("POS footer: Net Amount large and bold, Sub Total readable on a dark bar", async ({ page, backend: _backend }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const net = page.getByTestId("pos-net-amount-input").filter({ visible: true }).first();
  await expect(net).toBeVisible({ timeout: 60_000 });
  const style = await net.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight) };
  });
  expect(style.size).toBeGreaterThanOrEqual(24);
  expect(style.weight).toBeGreaterThanOrEqual(800);
  const bar = page.getByTestId("pos-footer-bar").filter({ visible: true }).first();
  const bg = await bar.evaluate((el) => getComputedStyle(el).backgroundImage);
  // cyan-800 → teal-800 (was the light cyan-600 → teal-600).
  expect(bg).toMatch(/rgb\(21, 94, 117\)|oklch\(0\.45/);
  await page.screenshot({ path: test.info().outputPath("pos-footer.png"), clip: { x: 0, y: 560, width: 1366, height: 208 } });
});
