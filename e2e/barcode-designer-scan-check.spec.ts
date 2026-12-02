import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Label Designer (Precision Pro), Dec 2026: 3-up small labels needed 5–6 scans. Under the barcode
 * height / line width the designer now says whether the barcode will print well in its space
 * (bar width in printer dots, blank space each side) or what to change.
 */
test("Label Designer shows whether the barcode will scan in its space", async ({ page, backend }) => {
  backend.tables.settings[0].bill_barcode_settings = { precision_pro_enabled: true, precision_print_mode: "thermal" };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/barcode-printing`);
  await page.getByRole("tab", { name: /Label Designer/ }).first().click({ timeout: 60_000 });
  const check = page.locator("[data-barcode-scan-check]").first();
  await expect(check).toBeVisible({ timeout: 30_000 });
  await expect(check).toContainText(/Barcode prints well|⚠/);
  await check.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("designer-scan-check.png") });

  // Squeeze the barcode to a thin line: the designer warns.
  const height = page.getByText("Barcode Height (% of label)").locator("xpath=following-sibling::input").first();
  await height.fill("10");
  await expect(check).toHaveAttribute("data-barcode-scan-check", "warn");
  await expect(check).toContainText(/tall; at least/);
});
