import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";
import { capturePrintedBill, printedBill } from "./support/printedBill";

/**
 * Patel R Choice (Dec 2026), Trendzo 80mm thermal POS bill. A line printed as
 * "SPYKAR SHIRT 2501 CLOTHS/GARMENTS MENS CASUAL SHIRT 15672" (name, category, style, barcode):
 * five rows on the roll for one shirt. Settings → Sale → "Invoice description sequence" already
 * let the shop leave details out, but only on two A4 formats; the Trendzo bill now follows it.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "SPYKAR SHIRT 2501", brand: "SPYKAR", category: "CLOTHS/GARMENTS",
  style: "MENS CASUAL SHIRT", color: null, hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active",
  deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "", barcode: "15672",
  sale_price: 2499, mrp: 2499, pur_price: 1200, stock_qty: 10, active: true, deleted_at: null, products: product,
};
const trendzo = { pos_bill_format: "thermal", pos_invoice_template: "trendzo-pos-80mm" };
const nameOnly = {
  invoice_description_sequence_enabled: true,
  invoice_description_sequence: "product_first",
  invoice_description_fields: { category: false, style: false, brand: false, color: false },
};

const descriptionLookups = (backend: { reads: { table: string; query: string }[] }) =>
  backend.reads.filter((r) => r.table === "products" && r.query.includes("select=id,product_name,brand,category,style,color"));

/** Scan the shirt, save with Cash, print, and return what was printed. */
async function billAndPreview(page: import("@playwright/test").Page) {
  await capturePrintedBill(page);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await scan.fill("15672");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]", { hasText: "15672" }).filter({ visible: true })).toHaveCount(1);
  await page.keyboard.press("F1");
  const saved = page.getByRole("alertdialog", { name: "Invoice Saved!" });
  await expect(saved).toBeVisible();
  await saved.getByRole("button", { name: "Print" }).click();
  return printedBill(page);
}

test("POS Trendzo bill prints only the product name when category and style are unticked", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...trendzo, ...nameOnly };
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/7" },
    items_inserted: 1,
    settled: true,
  }));

  const preview = await billAndPreview(page);
  const line = preview.locator(".tz-item-name").first();
  await expect(line).toHaveText("SPYKAR SHIRT 2501 15672");
  await page.screenshot({ path: test.info().outputPath("trendzo-name-only.png") });
  // The bill itself is saved with the full description, as before.
  const items = (backend.rpcCalls("save_sale_with_items_numbered")[0] as { p_items: Record<string, unknown>[] }).p_items;
  expect(items[0].product_name).toBe("SPYKAR SHIRT 2501-CLOTHS/GARMENTS-MENS CASUAL SHIRT-SPYKAR");
  // Billing asked the database nothing for it: the scanned line carries its own details.
  expect(descriptionLookups(backend)).toEqual([]);
});

test("POS Trendzo bill: with the option off the description prints as before", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...trendzo };
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/7" },
    items_inserted: 1,
    settled: true,
  }));

  const preview = await billAndPreview(page);
  await expect(preview.locator(".tz-item-name").first()).toHaveText(
    "SPYKAR SHIRT 2501 CLOTHS/GARMENTS MENS CASUAL SHIRT SPYKAR 15672",
  );
  expect(descriptionLookups(backend)).toEqual([]);
});

test("POS Trendzo bill: the shop keeps the brand and drops the rest", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = {
    ...trendzo,
    ...nameOnly,
    invoice_description_sequence: "brand_first",
    invoice_description_fields: { category: false, style: false, brand: true, color: false },
  };
  backend
    .addRows("products", [{ ...product, product_name: "SHIRT 2501" }])
    .addRows("product_variants", [{ ...variant, products: { ...product, product_name: "SHIRT 2501" } }]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/7" },
    items_inserted: 1,
    settled: true,
  }));

  const preview = await billAndPreview(page);
  await expect(preview.locator(".tz-item-name").first()).toHaveText("SPYKAR SHIRT 2501 15672");
});

test("POS Dashboard reprint of a saved bill follows the option too (product looked up once)", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...trendzo, ...nameOnly };
  // The Preview icon is hidden by default; this shop has turned it on from Column Settings.
  backend.tables.settings[0].dashboard_settings = { pos_dashboard: { previewIcon: true } };
  const item = {
    id: "si-1", sale_id: "sale-7", product_id: "p1", variant_id: "v1",
    product_name: "SPYKAR SHIRT 2501-CLOTHS/GARMENTS-MENS CASUAL SHIRT-SPYKAR", size: "M", color: "", barcode: "15672",
    quantity: 1, unit_price: 2499, mrp: 2499, discount_percent: 15, gst_percent: 5, line_total: 2124, hsn_code: "6205",
    discount_share: 0, deleted_at: null,
  };
  backend.addRows("products", [product]).addRows("sale_items", [item]).addRows("sales", [
    {
      id: "sale-7", organization_id: E2E_ORG_ID, sale_number: "POS/26-27/7", sale_type: "pos", sale_date: new Date().toISOString(),
      created_at: new Date().toISOString(), customer_id: null, customer_name: "Walk-in Customer", payment_status: "completed",
      payment_method: "cash", is_cancelled: false, deleted_at: null, sale_return_adjust: 0, refund_amount: 0, cash_amount: 2124,
      card_amount: 0, upi_amount: 0, discount_amount: 375, flat_discount_amount: 0, points_redeemed_amount: 0, gross_amount: 2499,
      round_off: 0, total_qty: 1, net_amount: 2124, paid_amount: 2124, sale_items: [item],
    },
  ]);

  await page.goto(`/${E2E_ORG_SLUG}/pos-dashboard`);
  const row = page.locator("tr", { hasText: "POS/26-27/7" }).filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByTitle("Preview Invoice").click();
  const line = page.locator(".tz-item-name").filter({ visible: true }).first();
  await expect(line).toHaveText("SPYKAR SHIRT 2501 15672", { timeout: 30_000 });
  expect(descriptionLookups(backend).length).toBeGreaterThan(0);
});
