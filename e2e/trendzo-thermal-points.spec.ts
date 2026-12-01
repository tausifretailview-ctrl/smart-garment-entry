import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Trendzo 80mm thermal POS bill (Patel R Choice, Dec 2026): the customer's points were not
 * printed. The bill now shows the points balance after this bill, and points redeemed on it.
 */
const scheme = { enable_points_system: true, points_ratio_amount: 100, points_per_ratio: 1, points_rounding: "floor" };
const trendzo = { pos_bill_format: "thermal", pos_invoice_template: "trendzo-pos-80mm" };

const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "COTTON SHIRT", brand: "ACME", category: "SHIRTS", style: null,
  color: "BLUE", hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "BLUE", barcode: "100001",
  sale_price: 1000, mrp: 1000, pur_price: 500, stock_qty: 10, active: true, deleted_at: null, products: product,
};
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", points_balance: 50, deleted_at: null };

test.beforeEach(async ({ backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant]).addRows("customers", [customer]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/9" },
    items_inserted: 1,
    settled: true,
  }));
  backend.onRpc("apply_customer_points", (args) => ({ applied: args.p_points, duplicate: false }));
});

async function billForRaviAndPreview(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const name = page.getByPlaceholder("Enter customer name or phone").filter({ visible: true });
  await name.fill("RAVI", { timeout: 60_000 });
  await page.getByRole("option", { name: /RAVI KUMAR/ }).click();
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await scan.fill("100001");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]", { hasText: "100001" }).filter({ visible: true })).toHaveCount(1);
  await page.keyboard.press("F1");
  const saved = page.getByRole("alertdialog", { name: "Invoice Saved!" });
  await expect(saved).toBeVisible();
  await saved.getByRole("button", { name: "Print" }).click();
  const preview = page.getByRole("dialog", { name: "Print Preview" });
  await expect(preview).toBeVisible();
  return preview;
}

test("Trendzo bill prints the customer's points balance after the bill", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme, ...trendzo };
  const preview = await billForRaviAndPreview(page);
  const points = preview.getByTestId("trendzo-points-balance").first();
  await expect(points).toBeVisible();
  // 50 before + 10 earned on the ₹1,000 bill.
  await expect(points).toContainText("Loyalty Points Balance");
  await expect(points).toContainText("60 pts");
  await page.screenshot({ path: test.info().outputPath("trendzo-points.png") });
});

test("Trendzo bill without points switched on prints no points line", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...trendzo };
  backend.tables.customers[0].points_balance = 0;
  const preview = await billForRaviAndPreview(page);
  await expect(preview.locator(".tz-grand-total").first()).toBeVisible();
  await expect(preview.getByTestId("trendzo-points-balance")).toHaveCount(0);
});
