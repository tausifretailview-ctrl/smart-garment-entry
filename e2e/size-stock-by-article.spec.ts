import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * KS Footwear (Dec 2026): TENIS is sold under Paragon (size group 3-8), Record (3-9) and Binny (no
 * group). "Search by article and size group" still listed it once per brand, as each brand has its
 * own size group. With Settings → "Search by article only" Size Stock lists TENIS once, with every
 * brand's row and the stock of each size added up across the brands.
 */
const sizeGroups = [
  { id: "g38", organization_id: E2E_ORG_ID, group_name: "3-8", sizes: ["3", "4", "5", "6", "7", "8"], created_at: "2026-01-01T00:00:00Z" },
  { id: "g39", organization_id: E2E_ORG_ID, group_name: "3-9", sizes: ["3", "4", "5", "6", "7", "8", "9"], created_at: "2026-01-02T00:00:00Z" },
];
const product = (id: string, brand: string, sizeGroupId: string | null) => ({
  id, organization_id: E2E_ORG_ID, product_name: "TENIS", brand, category: null, style: null, color: null, hsn_code: "6404",
  gst_per: 5, image_url: null, product_type: "goods", status: "active", size_group_id: sizeGroupId, deleted_at: null,
});
const products = [product("p-paragon", "PARAGON", "g38"), product("p-record", "RECORD", "g39"), product("p-binny", "BINNY", null)];
const stock: Record<string, Record<string, number>> = {
  "p-paragon": { "3": 1, "5": 2, "8": 1 },
  "p-record": { "5": 3, "9": 4 },
  "p-binny": { "5": 1 },
};
const variantsOf = (p: (typeof products)[number]) =>
  Object.entries(stock[p.id]).map(([size, qty]) => ({
    id: `v-${p.id}-${size}`, organization_id: E2E_ORG_ID, product_id: p.id, size, color: "WHITE", barcode: `${p.id}-${size}`,
    mrp: 499, pur_price: 300, sale_price: 450, stock_qty: qty, active: true, deleted_at: null,
  }));

function seed(backend: MockBackend, saleSettings: Record<string, boolean>) {
  Object.assign(backend.tables.settings[0], { sale_settings: saleSettings });
  backend
    .addRows("size_groups", sizeGroups)
    .addRows("products", products.map((p) => ({ ...p, product_variants: variantsOf(p) })))
    .addRows("product_variants", products.flatMap((p) => variantsOf(p).map((v) => ({ ...v, products: p }))));
}

async function openSizeStock(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}`);
  const open = page.getByRole("button", { name: /Size Stock/ }).filter({ visible: true }).first();
  await expect(open).toBeVisible({ timeout: 60_000 });
  await open.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Size Stock" });
  await dialog.getByRole("textbox").first().fill("TEN");
  return dialog;
}

test("Size Stock: by article only, TENIS of every brand and size group is one result with sizes added up", async ({ page, backend }) => {
  seed(backend, { stock_search_by_article: true, stock_search_by_size_group: true });
  const dialog = await openSizeStock(page);
  const results = dialog.getByRole("option").filter({ hasText: "TENIS" });
  await expect(results).toHaveCount(1);
  for (const brand of ["PARAGON", "RECORD", "BINNY"]) await expect(results.first()).toContainText(brand);

  await results.first().click();
  const table = dialog.locator("table");
  await expect(table.locator("thead th")).toHaveText(["PRODUCT", "3", "5", "8", "9", "STOCK"], { ignoreCase: true });
  await expect(table.locator("tbody tr")).toHaveCount(4); // three brands + Total
  const total = dialog.getByTestId("size-stock-total-row");
  await expect(total.locator("td")).toHaveText(["Total Stock", "1", "6", "1", "4", "12"]);
});

test("Size Stock: by article and size group alone still lists TENIS once per size group", async ({ page, backend }) => {
  seed(backend, { stock_search_by_size_group: true });
  const dialog = await openSizeStock(page);
  await expect(dialog.getByRole("option").filter({ hasText: "TENIS" })).toHaveCount(3);
});
