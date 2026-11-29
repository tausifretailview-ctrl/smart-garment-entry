import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill live stock (Nov 2026): its own STOCK column right after PRODUCT (it sat under the
 * barcode). A new bill shows "Stock 10 · 9 left"; a saved bill shows only what is left ("4 left"),
 * since its pieces have already left the stock.
 */
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", opening_balance: 0, deleted_at: null };
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "BT55-A WALK-MN", brand: "WALK", category: "SHOES", style: null, color: "TAN",
  hsn_code: "6402", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = (stock: number) => ({
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "41", color: "TAN", barcode: "40003294",
  sale_price: 344.88, mrp: 479, pur_price: 250, stock_qty: stock, active: true, deleted_at: null, products: product,
});

test("new bill: STOCK column after PRODUCT shows stock and what is left", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant(10)]);
  backend.tables.settings[0].sale_settings = { enable_size_grid_sales: false };
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await scan.fill("40003294");
  await scan.press("Enter");

  const headers = page.locator("table[aria-label='Invoice line items'] thead th").filter({ visible: true });
  await expect(headers.nth(1)).toHaveText("PRODUCT");
  await expect(headers.nth(2)).toHaveText("STOCK");
  const line = page.locator("tr", { hasText: "40003294" });
  await expect(line.locator("td").nth(2).locator(".sale-line-stock")).toHaveText("Stock 10 · 9 left");
  // Not under the barcode any more.
  await expect(line.locator("td", { hasText: "40003294" }).locator(".sale-line-stock")).toHaveCount(0);
});

test("saved bill: only what is left", async ({ page, backend }) => {
  // 6 in stock before the bill; the saved bill took 2 → 4 in the shop now.
  backend
    .addRows("customers", [customer])
    .addRows("products", [product])
    .addRows("product_variants", [variant(4)])
    .addRows("sales", [
      {
        id: "sale-9", organization_id: E2E_ORG_ID, sale_number: "INV/26-27/9", sale_type: "invoice", sale_date: new Date().toISOString(),
        customer_id: "cust-1", customer_name: "RAVI KUMAR", gross_amount: 689.76, discount_amount: 0, flat_discount_amount: 0,
        flat_discount_percent: 0, other_charges: 0, round_off: 0.24, net_amount: 690, paid_amount: 0, payment_status: "pending",
        payment_method: "pay_later", deleted_at: null, is_cancelled: false,
        sale_items: [
          {
            id: "si-1", sale_id: "sale-9", product_id: "p1", variant_id: "v1", product_name: "BT55-A WALK-MN", size: "41",
            barcode: "40003294", color: "TAN", quantity: 2, unit_price: 344.88, mrp: 479, discount_percent: 0,
            gst_percent: 5, line_total: 689.76, hsn_code: "6402", discount_share: 0, deleted_at: null,
          },
        ],
      },
    ]);
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  await page.waitForLoadState("networkidle");
  await page.evaluate((url) => {
    window.history.pushState({ usr: { editInvoiceId: "sale-9" }, key: "e2e", idx: 1 }, "", url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }, `/${E2E_ORG_SLUG}/sales-invoice`);

  const line = page.locator("tr", { hasText: "40003294" });
  await expect(line).toHaveCount(1, { timeout: 60_000 });
  await expect(line.locator(".sale-line-stock")).toHaveText("4 left");
  await page.screenshot({ path: test.info().outputPath("saved-bill-left-only.png") });
});
