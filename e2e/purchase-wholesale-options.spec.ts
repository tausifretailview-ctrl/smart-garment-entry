import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Wholesale distributor options (Tausif, 18 Dec 2026), Settings → Purchase, off by default:
 * colour × size qty window with live stock, Size wise bill view, name-only search, hide
 * category / style / brand, and typing an own barcode on a line.
 */
const product = {
  id: "p-cardo", organization_id: E2E_ORG_ID, product_name: "CARDO (1949)", brand: "GO RIDE",
  category: "GENTS SPORTS", style: "SHOES", color: "", hsn_code: "64041990", gst_per: 5, purchase_gst_percent: 5,
  default_pur_price: 1101, default_sale_price: 1201.85, size_group_id: null, uom: "NOS", requires_imei: false, deleted_at: null,
};
let n = 0;
const variant = (color: string, size: string, stock: number) => ({
  id: `v-${color}-${size}`, organization_id: E2E_ORG_ID, product_id: product.id, size, color,
  barcode: `52000${String(++n).padStart(4, "0")}`, barcode_source: "generated",
  pur_price: 1101, sale_price: 1201.85, mrp: 1849, active: true, deleted_at: null, stock_qty: stock,
  created_at: "2026-11-01T10:00:00Z", last_purchase_date: null, products: product,
});

function seed(backend: MockBackend, opts: Record<string, boolean>) {
  n = 0;
  backend.tables.settings[0].purchase_settings = { same_barcode_series: true, ...opts };
  backend.addRows("products", [product]);
  const rows: ReturnType<typeof variant>[] = [];
  const stock: Record<string, number[]> = { "NAVY/RUST": [3, -1, 2, 1, 0], "BLK/GREY": [0, 1, 5, 2, 1], "WHT/NAVY": [2, 4, 3, 0, 1] };
  for (const [color, list] of Object.entries(stock)) {
    ["6", "7", "8", "9", "10"].forEach((size, i) => rows.push(variant(color, size, list[i])));
  }
  backend.addRows("product_variants", rows);
}

test("Colour × size window: sizes across, colours down, live stock, adds the typed qty", async ({ page, backend }) => {
  seed(backend, {
    wholesale_matrix_qty_window: true,
    wholesale_search_name_only: true,
    wholesale_size_wise_view: true,
    wholesale_hide_category_style_brand: true,
  });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const search = page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...").filter({ visible: true });
  await search.fill("CARDO", { timeout: 60_000 });
  const nameRow = page.getByTestId("purchase-search-name-only").filter({ visible: true });
  await expect(nameRow).toHaveCount(1);
  await expect(nameRow).toContainText("CARDO (1949)");
  // Brand shows on the name-only search line even with "hide category / style / brand" on
  // (Tausif, 29 Dec 2026); category and style stay hidden.
  await expect(page.getByTestId("purchase-search-name-only-brand").filter({ visible: true })).toHaveText("GO RIDE");
  await expect(page.locator(".purchase-search-dropdown").filter({ visible: true })).not.toContainText("GENTS SPORTS");
  await page.screenshot({ path: test.info().outputPath("1-search-name-only.png") });
  await nameRow.click();

  const dialog = page.getByTestId("purchase-matrix-dialog");
  await expect(dialog.getByTestId("purchase-matrix-color")).toHaveText(["BLK/GREY", "NAVY/RUST", "WHT/NAVY"]);
  await expect(dialog.getByLabel("NAVY/RUST size 7 qty").locator("..")).toContainText("Stk -1");
  await dialog.getByLabel("NAVY/RUST size 6 qty").fill("2");
  await dialog.getByLabel("NAVY/RUST size 6 qty").press("Enter");
  await page.keyboard.type("3");
  await dialog.getByLabel("BLK/GREY size 8 qty").fill("4");
  await expect(dialog.getByTestId("purchase-matrix-total")).toHaveText("9");
  await page.screenshot({ path: test.info().outputPath("2-matrix-window.png") });
  await dialog.getByTestId("purchase-matrix-confirm").click();

  const lines = page.locator("tr.purchase-bill-line-row").filter({ visible: true });
  await expect(lines).toHaveCount(3);
  await expect(lines.first()).not.toContainText("GO RIDE");
  await page.screenshot({ path: test.info().outputPath("3-barcode-wise.png") });

  await page.getByTestId("purchase-line-view-switch").getByText("Size wise").click();
  const rows = page.getByTestId("purchase-size-wise-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("NAVY/RUST");
  await expect(rows.first()).toContainText("BLK/GREY");
  await page.screenshot({ path: test.info().outputPath("4-size-wise.png") });
});

test("Own barcode: click the line barcode, type a new code", async ({ page, backend }) => {
  seed(backend, { wholesale_manual_barcode_edit: true });
  backend.honourInFilters("product_variants");
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const search = page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...").filter({ visible: true });
  await search.fill("CARDO", { timeout: 60_000 });
  await page.locator(".purchase-search-dropdown").filter({ visible: true }).locator(":scope > div button").first().click();
  const anyQty = page.locator('[role="dialog"] input[type="number"]').first();
  await anyQty.fill("1");
  await page.keyboard.press("Control+a");
  const line = page.locator("tr.purchase-bill-line-row").filter({ visible: true }).first();
  await expect(line).toBeVisible();
  await line.getByTestId("purchase-line-barcode-edit").click();
  const box = line.getByLabel("Own barcode");
  await box.fill("8905701234567");
  await page.screenshot({ path: test.info().outputPath("5-own-barcode-typing.png") });
  await box.press("Enter");
  await expect(line.getByTestId("purchase-line-barcode-edit")).toHaveText("8905701234567");
});
