import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice (Dec 2026): "09 WINE ROOM" was bought at Buy 390 / Sale 520 and later at
 * Buy 435 / Sale 580 (a new size row with its own barcode). Purchase search showed one row
 * "Buy ₹390–₹435 · Sale ₹520–₹580" and picking it loaded 520; the shop wanted 580.
 * Now each rate is its own row, newest first.
 */
const product = {
  id: "p-wine", organization_id: E2E_ORG_ID, product_name: "09 WINE ROOM", brand: "SWISS BEAUTY",
  category: "COSMETICS", style: "MATTE LIPSTICK", color: "", hsn_code: "3304", gst_per: 18, purchase_gst_percent: 18,
  default_pur_price: 390, default_sale_price: 520, size_group_id: null, uom: "NOS", requires_imei: false, deleted_at: null,
};
const variant = (id: string, barcode: string, pur: number, sale: number, createdAt: string) => ({
  id, organization_id: E2E_ORG_ID, product_id: product.id, size: "None", color: "", barcode, barcode_source: "external",
  pur_price: pur, sale_price: sale, mrp: 0, active: true, deleted_at: null, created_at: createdAt, last_purchase_date: null,
  products: product,
});

test("Purchase search: the same size at two rates shows each rate; picking 580 loads Buy 435 / Sale 580", async ({ page, backend }) => {
  backend.addRows("products", [product]);
  backend.addRows("product_variants", [
    variant("v-old", "8901000000520", 390, 520, "2026-08-01T10:00:00Z"),
    variant("v-new", "8901000000580", 435, 580, "2026-11-20T10:00:00Z"),
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const search = page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...").filter({ visible: true });
  await search.fill("WINE", { timeout: 60_000 });

  const dropdown = page.locator(".purchase-search-dropdown").filter({ visible: true });
  const rows = dropdown.locator(":scope > div");
  await expect(rows).toHaveCount(2);
  // Newest rate first; each row its own rate (no 390–435 range any more).
  await expect(rows.nth(0)).toContainText("Buy: ₹435.00");
  await expect(rows.nth(0)).toContainText("Sale: ₹580.00");
  await expect(rows.nth(0).getByTestId("purchase-search-rate-tiers")).toHaveText("2 rates");
  await expect(rows.nth(1)).toContainText("Sale: ₹520.00");
  await expect(dropdown).not.toContainText("₹520.00 – ₹580.00");
  await page.screenshot({ path: test.info().outputPath("purchase-two-rates.png") });

  await rows.nth(0).locator("button").first().click();
  const line = page.locator("tr.purchase-bill-line-row").filter({ visible: true });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("09 WINE ROOM");
  const values = await line.locator("input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  expect(values).toContain("435");
  expect(values).toContain("580");
  expect(values).not.toContain("520");
  await expect(line).toContainText("8901000000580");
});

test("Purchase search: the older rate is still there to pick (Buy 390 / Sale 520)", async ({ page, backend }) => {
  backend.addRows("products", [product]);
  backend.addRows("product_variants", [
    variant("v-old", "8901000000520", 390, 520, "2026-08-01T10:00:00Z"),
    variant("v-new", "8901000000580", 435, 580, "2026-11-20T10:00:00Z"),
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...").filter({ visible: true }).fill("WINE", { timeout: 60_000 });
  const rows = page.locator(".purchase-search-dropdown").filter({ visible: true }).locator(":scope > div");
  await expect(rows).toHaveCount(2);
  await rows.nth(1).locator("button").first().click();
  const line = page.locator("tr.purchase-bill-line-row").filter({ visible: true });
  await expect(line).toHaveCount(1);
  const values = await line.locator("input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  expect(values).toContain("390");
  expect(values).toContain("520");
});
