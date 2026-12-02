import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Wholesale, no barcode (Dec 2026): a product is a name, brand and colours; each colour is one
 * stock row (size "None", no barcode). Purchase picks the product, takes every colour in one
 * grid and puts the qty on each colour's own row: no new row, no barcode, no barcode printing.
 */
const product = {
  id: "p-shirt", organization_id: E2E_ORG_ID, product_name: "SHIRT 101", brand: "ACME", category: "SHIRTS",
  style: "", color: "", hsn_code: "6205", gst_per: 5, purchase_gst_percent: 5, default_pur_price: 300,
  default_sale_price: 450, size_group_id: null, uom: "NOS", requires_imei: false, status: "active", deleted_at: null,
  product_type: "goods",
};
const colourRow = (id: string, color: string, stock: number) => ({
  id, organization_id: E2E_ORG_ID, product_id: product.id, size: "None", color, barcode: "", barcode_source: "none",
  pur_price: 300, sale_price: 450, mrp: 0, stock_qty: stock, active: true, deleted_at: null,
  created_at: "2026-11-01T10:00:00Z", last_purchase_date: null, products: product,
});

function setup(backend: MockBackend) {
  backend.tables.settings[0].purchase_settings = { barcode_mode: "none" };
  backend.tables.settings[0].product_settings = { business_type: "wholesale", default_size_group: "none" };
  backend.addRows("products", [product]);
  backend.addRows("product_variants", [colourRow("v-red", "RED", 10), colourRow("v-blue", "BLUE", 4)]);
}

test("Purchase: every colour in one grid, each on its own row; no new row, no barcode", async ({ page, backend }) => {
  setup(backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...").filter({ visible: true }).fill("SHIRT", { timeout: 60_000 });
  const rows = page.locator(".purchase-search-dropdown").filter({ visible: true }).locator(":scope > div");
  await expect(rows).toHaveCount(1);
  await rows.first().locator("button").first().click();

  const grid = page.getByRole("dialog").filter({ hasText: "RED" });
  await expect(grid).toContainText("BLUE");
  const qty = grid.locator('input[data-size-qty="1"]');
  await expect(qty).toHaveCount(2);
  await qty.nth(0).fill("6");
  await qty.nth(1).fill("3");
  await page.screenshot({ path: test.info().outputPath("wholesale-purchase-grid.png") });
  await grid.locator("button[data-size-grid-add]").first().click();

  const lines = page.locator("tr.purchase-bill-line-row").filter({ visible: true });
  await expect(lines).toHaveCount(2);
  await expect(lines.filter({ hasText: "BLUE" })).toHaveCount(1);
  await expect(lines.filter({ hasText: "RED" })).toHaveCount(1);
  // Each colour's own row: nothing new made, no barcode asked for.
  expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "product_variants")).toHaveLength(0);
  expect(backend.rpcCalls("generate_next_barcode")).toHaveLength(0);
  expect(backend.rpcCalls("generate_next_barcodes")).toHaveLength(0);
  await page.screenshot({ path: test.info().outputPath("wholesale-purchase-lines.png") });
});

test("Add Product in a wholesale shop: no barcode column, 'No barcode' shown", async ({ page, backend }) => {
  setup(backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByRole("button", { name: /Add New Product/ }).first().click({ timeout: 60_000 });
  await expect(page.locator("#product_name")).toBeVisible({ timeout: 30_000 });
  const dialog = page.getByRole("dialog").filter({ has: page.locator("#product_name") });
  await expect(dialog).not.toContainText("Auto Barcode");
  await expect(dialog.getByPlaceholder("Barcode")).toHaveCount(0);
});

test("Sale Bill: every colour of the product in one grid with its stock", async ({ page, backend }) => {
  setup(backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  await page.getByPlaceholder("Browse products by name, brand, category, size...").filter({ visible: true }).click({ timeout: 60_000 });
  await page.getByPlaceholder("Search by name, barcode, brand, style...").fill("SHIRT");
  await page.locator("[cmdk-item]").filter({ hasText: "SHIRT 101" }).first().click();

  const grid = page.getByRole("dialog").filter({ hasText: "BLUE" });
  await expect(grid).toContainText("RED");
  // Both colours at once (one colour at a time before).
  await expect(grid.locator('input[data-size-qty="1"]')).toHaveCount(2);
  await expect(grid).toContainText("Stock: 10");
  await expect(grid).toContainText("Stock: 4");
  await page.screenshot({ path: test.info().outputPath("wholesale-sale-grid.png") });
});

test("Business type Wholesale alone (Barcode Mode left on Auto): Purchase makes no barcode, no BARCODE / SIZE columns", async ({ page, backend }) => {
  setup(backend);
  backend.tables.settings[0].purchase_settings = { barcode_mode: "auto" };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...").filter({ visible: true }).fill("SHIRT", { timeout: 60_000 });
  await page.locator(".purchase-search-dropdown").filter({ visible: true }).locator(":scope > div").first().locator("button").first().click();
  const grid = page.getByRole("dialog").filter({ hasText: "RED" });
  await grid.locator('input[data-size-qty="1"]').first().fill("2");
  await grid.locator("button[data-size-grid-add]").first().click();
  await expect(page.locator("tr.purchase-bill-line-row").filter({ visible: true })).toHaveCount(1);
  const header = page.locator("thead").filter({ hasText: "ITEM NAME" }).filter({ visible: true }).first();
  await expect(header).not.toContainText("BARCODE");
  await expect(header).not.toContainText("SIZE");
  expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "product_variants")).toHaveLength(0);
  expect(backend.rpcCalls("generate_next_barcode")).toHaveLength(0);
});

test("Purchase lines fill the window in a wholesale shop: no empty column on the right, no Batch / Expiry", async ({ page, backend }) => {
  setup(backend);
  // The shop had batch / expiry switched on earlier; MRP shown.
  backend.tables.settings[0].purchase_settings = { barcode_mode: "none", track_batch_expiry: true, show_mrp: true };
  await page.setViewportSize({ width: 1366, height: 728 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...").filter({ visible: true }).fill("SHIRT", { timeout: 60_000 });
  await page.locator(".purchase-search-dropdown").filter({ visible: true }).locator(":scope > div").first().locator("button").first().click();
  const grid = page.getByRole("dialog").filter({ hasText: "RED" });
  await grid.locator('input[data-size-qty="1"]').first().fill("5");
  await grid.locator("button[data-size-grid-add]").first().click();
  const line = page.locator("tr.purchase-bill-line-row").filter({ visible: true });
  await expect(line).toHaveCount(1);
  await expect(line).not.toContainText("BATCH / EXPIRY");
  const m = await page.evaluate(() => {
    const t = document.querySelector("table.erp-entry-lines-table") as HTMLElement;
    const scroll = t.parentElement as HTMLElement;
    const ths = Array.from(t.querySelectorAll("thead th"));
    const last = ths[ths.length - 1].getBoundingClientRect();
    const item = ths.find((th) => (th.textContent || "").includes("ITEM NAME"))!.getBoundingClientRect();
    return { table: t.getBoundingClientRect(), scrollW: scroll.clientWidth, lastRight: last.right, itemW: item.width };
  });
  // The table fits its area (nothing cut off) and its columns reach its right edge (no empty column).
  expect(Math.round(m.table.width)).toBeLessThanOrEqual(m.scrollW + 1);
  expect(Math.abs(m.table.right - m.lastRight)).toBeLessThanOrEqual(2);
  expect(m.itemW).toBeGreaterThan(250);
  await page.screenshot({ path: test.info().outputPath("wholesale-purchase-fit.png") });
});
