import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill: older stock of the same item (Nov 2026). Garments get a new barcode on every repeat
 * purchase, so the same item (product, size, colour) sits under several barcodes. After a scan, a
 * small icon shows the older barcodes still in stock; "Use this" bills the older one instead.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "BT55-A WALK-MN", brand: "WALK", category: "SHOES", style: null, color: "TAN",
  hsn_code: "6402", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = (id: string, barcode: string, extra: Record<string, unknown> = {}) => ({
  id, product_id: "p1", organization_id: E2E_ORG_ID, size: "41", color: "TAN", barcode,
  sale_price: 344.88, mrp: 479, pur_price: 250, stock_qty: 4, active: true, deleted_at: null, products: product,
  created_at: "2026-01-01T00:00:00Z", ...extra,
});
const variants = [
  variant("v-new", "40003294"),
  variant("v-june", "1000003521", { stock_qty: 2, mrp: 449, sale_price: 320 }),
  variant("v-other-size", "40003299", { size: "42", stock_qty: 5 }),
];
const batches = [
  { id: "b1", organization_id: E2E_ORG_ID, variant_id: "v-new", bill_number: "PUR/9", purchase_date: "2026-11-20T10:00:00Z", quantity: 4 },
  { id: "b2", organization_id: E2E_ORG_ID, variant_id: "v-june", bill_number: "PUR/2", purchase_date: "2026-06-12T10:00:00Z", quantity: 2 },
  { id: "b3", organization_id: E2E_ORG_ID, variant_id: "v-other-size", bill_number: "PUR/1", purchase_date: "2026-05-01T10:00:00Z", quantity: 5 },
];

test("after a scan, the clock icon shows the same item bought earlier; Use this bills the older barcode", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", variants).addRows("batch_stock", batches);
  backend.tables.settings[0].sale_settings = { enable_size_grid_sales: false };
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await scan.fill("40003294");
  await scan.press("Enter");

  const newLine = page.locator("tr", { hasText: "40003294" });
  await expect(newLine).toHaveCount(1);
  const icon = newLine.getByTestId("sale-line-older-stock-button");
  await expect(icon).toBeVisible();
  await icon.click();
  const pop = page.getByTestId("sale-line-older-stock-popover");
  await expect(pop).toBeVisible();
  // Only the same size and colour, bought before this barcode.
  const options = pop.getByTestId("sale-line-older-stock-option");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("1000003521");
  await expect(options.first()).toContainText("Bought 12 Jun 2026");
  await expect(options.first()).toContainText("In shop 2");
  await page.screenshot({ path: test.info().outputPath("older-stock-popover.png") });

  await pop.getByRole("button", { name: "Use older barcode 1000003521" }).click();
  const oldLine = page.locator("tr", { hasText: "1000003521" });
  await expect(oldLine).toHaveCount(1);
  await expect(oldLine.locator("input.sale-qty-box")).toHaveValue("1");
  await expect(page.locator("tr", { hasText: "40003294" })).toHaveCount(0);
  // The older barcode is billed at its own price; it is the oldest, so no icon on it.
  await expect(oldLine).toContainText("320");
  await expect(oldLine.getByTestId("sale-line-older-stock-button")).toHaveCount(0);
});

test("Settings → Sale can turn the suggestion off", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", variants).addRows("batch_stock", batches);
  backend.tables.settings[0].sale_settings = { enable_size_grid_sales: false, sale_older_stock_hint: false };
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await scan.fill("40003294");
  await scan.press("Enter");
  const line = page.locator("tr", { hasText: "40003294" });
  await expect(line.locator(".sale-line-stock")).toBeVisible();
  await expect(line.getByTestId("sale-line-older-stock-button")).toHaveCount(0);
  expect(backend.readsOf("batch_stock")).toHaveLength(0);
});
