import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill → Columns → Margin (Dec 2026): after Total, each line's margin in ₹ and % from the
 * purchase cost with GST (landing cost of the latest purchase bill; for opening stock, the
 * product's purchase rate plus GST). Off until the user ticks it; screen only.
 */
const product = (id: string, name: string, gst: number) => ({
  id, organization_id: E2E_ORG_ID, product_name: name, brand: "TRENZO", category: "SHIRT", style: null, color: null,
  hsn_code: null, gst_per: gst, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
});
const shirt = product("p1", "SHIRT-TEST-2", 18);
const tee = product("p2", "TEE-OPENING", 5);
const variant = (id: string, p: ReturnType<typeof product>, barcode: string, sale: number, pur: number) => ({
  id, product_id: p.id, organization_id: E2E_ORG_ID, size: "M", color: null, barcode, sale_price: sale, mrp: sale, pur_price: pur,
  stock_qty: 20, active: true, deleted_at: null, products: p,
});
const purchaseBill = {
  software_bill_no: "PUR/26-27/7", supplier_name: "RAJ TEXTILES", bill_date: "2026-11-20", created_at: "2026-11-20T10:00:00Z",
  gross_amount: 1000, discount_amount: 0, other_charges: 0, round_off: 0, is_dc_purchase: false, is_cancelled: false,
  organization_id: E2E_ORG_ID, deleted_at: null,
};

const headers = async (page: import("@playwright/test").Page) =>
  (await page.locator("thead th").allInnerTexts()).map((h) => h.replace(/\s+/g, " ").trim()).filter(Boolean);

test("Margin column: off by default, then ₹ and % per line after Total, with a bill total", async ({ page, backend }) => {
  backend
    .addRows("products", [shirt, tee])
    .addRows("product_variants", [variant("v1", shirt, "300001", 2650, 1000), variant("v2", tee, "300002", 499, 300)])
    .addRows("purchase_items", [
      { id: "pi1", sku_id: "v1", bill_id: "pb1", pur_price: 1000, qty: 1, line_total: 1000, gst_per: 18, created_at: "2026-11-20T10:00:00Z", deleted_at: null, purchase_bills: purchaseBill },
    ])
    .honourInFilters("purchase_items");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  for (const code of ["300001", "300002"]) {
    await scan.fill(code);
    await scan.press("Enter");
    await expect(page.locator(`tbody tr[data-line-barcode='${code}']`)).toBeVisible();
  }

  // Off by default, and not counted as a hidden column.
  expect(await headers(page)).not.toContain("MARGIN");
  await expect(page.getByTestId("sale-columns-button")).not.toContainText("hidden");

  await page.getByTestId("sale-columns-button").click();
  const panel = page.getByTestId("sale-columns-panel");
  await expect(panel.getByTestId("sale-columns-margin-note")).toBeVisible();
  await panel.getByLabel("Show Margin").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sale-columns-button")).not.toContainText("hidden");

  // Right after Total.
  const h = await headers(page);
  expect(h.indexOf("MARGIN")).toBe(h.indexOf("TOTAL") + 1);

  // Bought on a purchase bill: 1,000 + 18% GST = 1,180; sold at 2,650 → ₹1,470, 55.5%.
  const shirtMargin = page.locator("tbody tr[data-line-barcode='300001']").getByTestId("sale-line-margin");
  await expect(shirtMargin).toContainText("₹1470.00");
  await expect(shirtMargin).toContainText("55.5%");
  await expect(shirtMargin).toHaveAttribute("title", "Purchase cost with GST ₹1180.00 each");
  // Opening stock (no purchase bill): purchase rate 300 + 5% GST = 315; sold at 499 → ₹184, 36.9%.
  const teeMargin = page.locator("tbody tr[data-line-barcode='300002']").getByTestId("sale-line-margin");
  await expect(teeMargin).toContainText("₹184.00");
  await expect(teeMargin).toContainText("36.9%");
  // Bill: 1,654 on 3,149 → 52.5%.
  await expect(page.getByTestId("sale-margin-total")).toContainText("₹1654.00");
  await expect(page.getByTestId("sale-margin-total")).toContainText("52.5%");

  // A second bill quantity changes the margin at once (no new purchase read needed).
  const qtyCell = page.locator("tbody tr[data-line-barcode='300001'] .sale-col-qty").first();
  await qtyCell.dblclick();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("2");
  await page.keyboard.press("Enter");
  await expect(shirtMargin).toContainText("₹2940.00");
  await page.locator(".sale-bill-lines-scroll").evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await page.screenshot({ path: test.info().outputPath("sale-bill-margin.png") });

  // Kept after a reload.
  await page.reload();
  await expect(page.getByPlaceholder("Scan barcode...").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  expect(await headers(page)).toContain("MARGIN");
});

test("Settings → Sale margin columns: MRP − Sale and Sale − Purchase shown for the shop", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { sale_margin_columns: "both" };
  const mrpVariant = { ...variant("v1", shirt, "300001", 2650, 1000), mrp: 2999 };
  backend
    .addRows("products", [shirt, tee])
    .addRows("product_variants", [mrpVariant, { ...variant("v2", tee, "300002", 499, 300), mrp: 0 }])
    .addRows("purchase_items", [
      { id: "pi1", sku_id: "v1", bill_id: "pb1", pur_price: 1000, qty: 1, line_total: 1000, gst_per: 18, created_at: "2026-11-20T10:00:00Z", deleted_at: null, purchase_bills: purchaseBill },
    ])
    .honourInFilters("purchase_items");
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  for (const code of ["300001", "300002"]) {
    await scan.fill(code);
    await scan.press("Enter");
    await expect(page.locator(`tbody tr[data-line-barcode='${code}']`)).toBeVisible();
  }

  // On without ticking anything in Columns, right after Total.
  const h = await headers(page);
  expect(h.indexOf("MRP MARGIN")).toBe(h.indexOf("TOTAL") + 1);
  expect(h.indexOf("MARGIN")).toBe(h.indexOf("TOTAL") + 2);

  // MRP 2,999 sold at 2,650 → ₹349, 11.6% of MRP. No MRP: the bill takes the sale price as MRP → ₹0.
  const shirtMrp = page.locator("tbody tr[data-line-barcode='300001']").getByTestId("sale-line-mrp-margin");
  await expect(shirtMrp).toContainText("₹349.00");
  await expect(shirtMrp).toContainText("11.6%");
  await expect(page.locator("tbody tr[data-line-barcode='300002']").getByTestId("sale-line-mrp-margin")).toContainText("₹0.00");
  await expect(page.getByTestId("sale-mrp-margin-total")).toContainText("₹349.00");
  await expect(page.locator("tbody tr[data-line-barcode='300001']").getByTestId("sale-line-margin")).toContainText("₹1470.00");
  await page.locator(".sale-bill-lines-scroll").evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  await page.screenshot({ path: test.info().outputPath("sale-bill-margin-setting.png") });

  // A user can still hide one with the Columns button.
  await page.getByTestId("sale-columns-button").click();
  await page.getByTestId("sale-columns-panel").getByLabel("Show MRP margin").click();
  await page.keyboard.press("Escape");
  expect(await headers(page)).not.toContain("MRP MARGIN");
  await expect(page.getByTestId("sale-columns-button")).toContainText("1 hidden");
});
