import * as XLSX from "xlsx";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * DEEJAY & SONS (Dec 2026): a stock file was imported, then the shop sent a corrected file
 * with today's stock and size groups. Import from Excel skipped every product already in
 * the software, so nothing changed. With "Update them from this file" the existing sizes get
 * the file's details, size group, MRP and stock; a new size joins the same product.
 */
test("Product Entry → Import Excel: update existing products with size group and live stock", async ({ page, backend }) => {
  // The shop's product sits past the first 1,000 products (one read used to stop there).
  const filler = Array.from({ length: 1_100 }, (_, i) => ({
    id: `f${String(i).padStart(5, "0")}`,
    organization_id: E2E_ORG_ID,
    product_name: `FILLER ${i}`,
    category: "OTHER",
    brand: null,
    style: null,
    color: null,
    deleted_at: null,
  }));
  backend.addRows("products", [
    ...filler,
    {
      id: "p-dj",
      organization_id: E2E_ORG_ID,
      product_name: "DJ SHIRT",
      category: "SHIRTS",
      brand: "DJ",
      style: null,
      color: null,
      hsn_code: "6205",
      gst_per: 5,
      uom: "NOS",
      default_pur_price: 400,
      default_sale_price: 800,
      size_group_id: null,
      deleted_at: null,
    },
  ]);
  backend.addRows("product_variants", [
    { id: "v-m", organization_id: E2E_ORG_ID, product_id: "p-dj", size: "M", barcode: "900001", stock_qty: 3, pur_price: 400, sale_price: 800, mrp: 999, deleted_at: null },
    { id: "v-l", organization_id: E2E_ORG_ID, product_id: "p-dj", size: "L", barcode: "900002", stock_qty: 0, pur_price: 400, sale_price: 800, mrp: 999, deleted_at: null },
  ]);
  backend.addRows("size_groups", [
    { id: "g-shirts", organization_id: E2E_ORG_ID, group_name: "Shirts S-XXL", sizes: ["S", "M", "L"] },
  ]);
  backend.onRpc("adjust_variant_stock", (args) => ({
    success: true,
    stock_before: 0,
    stock_after: args.p_set_to,
    opening_before: 0,
    opening_after: args.p_set_to,
    change: args.p_set_to,
  }));

  // The shop's file: category changed, size group named, MRP and today's stock; XL is new.
  const sheet = XLSX.utils.json_to_sheet([
    { "Product Name": "DJ SHIRT", Category: "FORMAL SHIRTS", Brand: "DJ", Size: "M", "Size Group": "shirts s-xxl", Barcode: "900001", MRP: 1299, Stock: 10 },
    { "Product Name": "DJ SHIRT", Category: "FORMAL SHIRTS", Brand: "DJ", Size: "L", "Size Group": "Shirts S-XXL", Barcode: "900002", MRP: "", Stock: 4 },
    { "Product Name": "DJ SHIRT", Category: "FORMAL SHIRTS", Brand: "DJ", Size: "XL", "Size Group": "Shirts S-XXL", Barcode: "900003", MRP: 1299, Stock: 6 },
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Stock");
  const buffer = Buffer.from(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));

  await page.goto(`/${E2E_ORG_SLUG}/product-entry`);
  await page.getByRole("button", { name: "Import Excel" }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog");
  await dialog.locator("#excel-upload").setInputFiles({
    name: "deejay-stock.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  });

  await dialog.getByTestId("excel-import-update-existing").check();
  await dialog.getByRole("button", { name: /Import \d+ Rows/ }).click();

  // Stock is set through the database function (it records the movement), for all three sizes.
  await expect.poll(() => backend.rpcCalls("adjust_variant_stock").length, { timeout: 30_000 }).toBe(2);
  const stock = Object.fromEntries(backend.rpcCalls("adjust_variant_stock").map((c) => [c.p_variant_id, c.p_set_to]));
  expect(stock).toEqual({ "v-m": 10, "v-l": 4 });

  const updates = (table: string) =>
    backend.calls.filter((c) => c.kind === "update" && c.name === table).map((c) => c.body as Record<string, unknown>);
  const inserts = (table: string) =>
    backend.calls.filter((c) => c.kind === "insert" && c.name === table).flatMap((c) => (Array.isArray(c.body) ? c.body : [c.body]) as Record<string, unknown>[]);

  // The existing group got the new size; no second group was made.
  expect(updates("size_groups")).toEqual([{ sizes: ["S", "M", "L", "XL"] }]);
  expect(inserts("size_groups")).toEqual([]);
  // Product details and size group overwritten; no duplicate product.
  expect(updates("products")).toEqual([{ category: "FORMAL SHIRTS", size_group_id: "g-shirts" }]);
  expect(inserts("products")).toEqual([]);
  // M's MRP changed; L's blank MRP left alone.
  expect(updates("product_variants")).toEqual([{ mrp: 1299 }]);
  // XL is a new size of the same product, with the file's stock.
  expect(inserts("product_variants")).toEqual([
    expect.objectContaining({ product_id: "p-dj", size: "XL", barcode: "900003", stock_qty: 6, opening_qty: 6, mrp: 1299 }),
  ]);
});

/**
 * Product Dashboard → Filter → Import Stock: the barcode lookup used the dashboard rows, which
 * hold no sizes until a row is opened (and only one page), so a shop's stock file found
 * nothing. Every size of the shop is read now, and the shop's own headers are accepted.
 */
test("Product Dashboard → Import Stock: finds sizes that are not on screen and sets their stock", async ({ page, backend }) => {
  backend.onRpc("get_product_catalog_page", () => [
    {
      product_id: "p-dj", product_name: "DJ SHIRT", product_type: "goods", category: "SHIRTS", brand: "DJ", style: "", color: "",
      hsn_code: "6205", gst_per: 5, default_pur_price: 400, default_sale_price: 800, status: "active", size_group_id: "",
      total_stock: 3, variant_count: 1,
    },
  ]);
  backend.onRpc("get_product_dashboard_stats", () => ({ total_items: 1, total_stock_qty: 3, purchase_value: 0, sale_value: 0 }));
  backend.onRpc("adjust_variant_stock", (args) => ({ success: true, stock_before: 0, stock_after: args.p_set_to, change: args.p_set_to }));
  // 1,050 sizes: the one in the file is past the first 1,000 rows and not on the dashboard page.
  backend.addRows("product_variants", Array.from({ length: 1_050 }, (_, i) => ({
    id: `v${String(i).padStart(5, "0")}`,
    organization_id: E2E_ORG_ID,
    product_id: i === 1_040 ? "p-dj" : `p-other-${i}`,
    size: i === 1_040 ? "M" : "FREE",
    barcode: String(800_000 + i),
    stock_qty: 3,
    deleted_at: null,
    products: { product_name: i === 1_040 ? "DJ SHIRT" : `OTHER ${i}`, color: null, product_type: "goods" },
  })));

  const sheet = XLSX.utils.json_to_sheet([
    { "Bar Code": String(800_000 + 1_040), Item: "DJ SHIRT M", Stock: 9 },
    { "Bar Code": "123", Item: "NOT IN SOFTWARE", Stock: 1 },
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Stock");
  const buffer = Buffer.from(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/products`);
  await expect(page.locator("tr").filter({ hasText: "DJ SHIRT" }).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Filter" }).filter({ visible: true }).first().click();
  await page.getByRole("button", { name: "Import Stock" }).filter({ visible: true }).first().click();

  const dialog = page.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "stock.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  });
  await expect(dialog).toContainText("1 variants to update");
  await expect(dialog.locator("tr").filter({ hasText: "DJ SHIRT" })).toContainText("9");
  await dialog.getByRole("button", { name: /Apply \(1\) Updates/ }).click();

  await expect.poll(() => backend.rpcCalls("adjust_variant_stock").length, { timeout: 30_000 }).toBe(1);
  expect(backend.rpcCalls("adjust_variant_stock")[0]).toMatchObject({ p_variant_id: "v01040", p_set_to: 9 });
});

/**
 * JINDAL TRADING (Dec 2026): a new price lot of an article comes with its own barcode for a
 * size the product already has (ORTHO H size 6: J20316 in the software, J25856 in the file).
 * "Skip them – only add new products and sizes" skipped the row because size 6 existed, so
 * about 100 new barcodes never came in. A row with a barcode the shop does not have is now
 * added as another size line; a barcode the shop already has is still skipped.
 */
test("Product Entry → Import Excel (skip mode): a new barcode for a size the product already has is added", async ({ page, backend }) => {
  backend.addRows("products", [
    {
      id: "p-ortho",
      organization_id: E2E_ORG_ID,
      product_name: "ORTHO H",
      category: "SLIPPER",
      brand: "DHL",
      style: "LADIES",
      color: "BROWN",
      deleted_at: null,
    },
  ]);
  backend.addRows("product_variants", [
    { id: "v-o6", organization_id: E2E_ORG_ID, product_id: "p-ortho", size: "6", barcode: "J20316", stock_qty: 0, deleted_at: null },
  ]);

  const sheet = XLSX.utils.json_to_sheet([
    { "Product Name": "ORTHO H", Category: "SLIPPER", Brand: "DHL", Style: "LADIES", Colour: "BROWN", Size: "6", Barcode: "J25856", MRP: 330, Stock: 25 },
    { "Product Name": "ORTHO H", Category: "SLIPPER", Brand: "DHL", Style: "LADIES", Colour: "BROWN", Size: "6", Barcode: "J20316", MRP: 330, Stock: 4 },
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Stock");
  const buffer = Buffer.from(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));

  await page.goto(`/${E2E_ORG_SLUG}/product-entry`);
  await page.getByRole("button", { name: "Import Excel" }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog");
  await dialog.locator("#excel-upload").setInputFiles({
    name: "jindal-new.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  });
  await dialog.getByTestId("excel-import-skip-existing").check();
  await dialog.getByRole("button", { name: /Import \d+ Rows/ }).click();

  const inserts = (table: string) =>
    backend.calls.filter((c) => c.kind === "insert" && c.name === table).flatMap((c) => (Array.isArray(c.body) ? c.body : [c.body]) as Record<string, unknown>[]);
  await expect.poll(() => inserts("product_variants").length, { timeout: 30_000 }).toBe(1);
  expect(inserts("products")).toEqual([]);
  expect(inserts("product_variants")).toEqual([
    expect.objectContaining({ product_id: "p-ortho", size: "6", barcode: "J25856", stock_qty: 25, opening_qty: 25 }),
  ]);
  expect(backend.calls.filter((c) => c.kind === "update" && c.name === "product_variants")).toEqual([]);
});
