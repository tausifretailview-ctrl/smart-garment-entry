import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Return like the Sale Bill (KS Footwear, Dec 2026): MRP column (when the Sale Bill shows
 * MRP) and Disc %. The customer's brand-wise discount is given by default when the barcode is
 * not on one of his bills; his own bill's discount when it is. unit_price saved = after discount.
 */
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "K.P.FOOTWEAR-POWAI", phone: "9800000001", deleted_at: null };
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "FL185", brand: "FLITE", category: "SLIPPER",
  hsn_code: "6402", gst_per: 5, product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "6", color: "GRAY", barcode: "1000003804",
  sale_price: 300, mrp: 349, pur_price: 150, gst_per: 5, stock_qty: 9, opening_qty: 10, active: true, deleted_at: null, products: product,
};
const soldLine = (customerId: string, over: Record<string, unknown> = {}) => ({
  id: "si-1", sale_id: "sale-0", variant_id: "v1", product_id: "p1", barcode: "1000003804", product_name: "FL185", size: "6",
  quantity: 1, unit_price: 300, per_qty_net_amount: 300, line_total: 300, mrp: 349, deleted_at: null,
  sales: { organization_id: E2E_ORG_ID, deleted_at: null, customer_id: customerId },
  // The mock server matches the embedded filter `sales.customer_id=eq.…` on this key.
  "sales.customer_id": customerId,
  ...over,
});

async function open(
  page: import("@playwright/test").Page,
  backend: import("./support/mockBackend").MockBackend,
  line: Record<string, unknown>,
  beforeGoto?: () => Promise<void>,
) {
  backend.addRows("customers", [customer]).addRows("products", [product]).addRows("product_variants", [variant]).addRows("sale_items", [line]);
  backend.addRows("customer_brand_discounts", [
    { id: "bd-1", organization_id: E2E_ORG_ID, customer_id: "cust-1", brand: "FLITE", discount_percent: 20 },
  ]);
  backend.onRpc("generate_sale_return_number", () => "SR/26-27/9");
  backend.onRpc("get_sold_variant_ids", () => [{ product_id: "p1", variant_id: "v1" }]);
  backend.onRpc("save_return_with_items_atomic", (args) => ({
    return: { ...(args.p_header as Record<string, unknown>), id: "ret-1", return_number: "SR/26-27/9" },
    return_number: "SR/26-27/9",
    items_inserted: (args.p_items as unknown[]).length,
  }));
  await beforeGoto?.();
  await page.goto(`/${E2E_ORG_SLUG}/sale-return-entry`);
  await expect(page.getByTestId("sale-return-number")).toHaveValue("SR/26-27/9", { timeout: 60_000 });
  await page.getByRole("combobox").filter({ hasText: "Select customer" }).click();
  await page.getByPlaceholder("Search by name or phone...").fill("K.P");
  await page.getByRole("option", { name: /K\.P\.FOOTWEAR-POWAI/ }).click();
  const scan = page.getByPlaceholder("SCAN BARCODE OR SEARCH BY NAME, BRAND, CATEGORY...");
  await scan.fill("1000003804");
  await scan.press("Enter");
  const row = page.locator("tr", { hasText: "FL185" });
  await expect(row).toHaveCount(1);
  // After adding a line the screen puts the cursor back in the scan box a moment later; wait for that,
  // or a slow CI run types the next value (Disc %) into the scan box instead.
  await expect(scan).toBeFocused();
  return row;
}

test("not on his bill: sale price less his brand-wise discount; MRP and Disc % shown; Disc % can be changed", async ({ page, backend }) => {
  const row = await open(page, backend, soldLine("cust-other"));
  await expect(page.getByTestId("sale-return-col-mrp")).toBeVisible();
  await expect(row.getByTestId("sale-return-line-mrp")).toHaveText("₹349.00");
  await expect(row.getByTestId("sale-return-line-price")).toContainText("₹300.00");
  await expect(row.getByTestId("sale-return-line-disc")).toHaveValue("20");
  await expect(row).toContainText("₹240.00");

  // The scan box is still focused from the scan, so the wait in open() can pass before the screen moves
  // the cursor back to it; on a slow CI run the 10 then lands in the scan box. Type it again if so.
  await expect(async () => {
    await row.getByTestId("sale-return-line-disc").fill("10");
    await expect(row.getByTestId("sale-return-line-disc")).toHaveValue("10", { timeout: 1_000 });
  }).toPass();
  await expect(row).toContainText("₹270.00");
  await page.screenshot({ path: test.info().outputPath("sale-return-brand-discount.png") });

  await page.getByRole("button", { name: "Save Return" }).click();
  await expect(page.getByText(/saved successfully/).first()).toBeVisible();
  const saves = backend.rpcCalls("save_return_with_items_atomic");
  expect(saves).toHaveLength(1);
  const items = (saves[0] as { p_items: Record<string, unknown>[] }).p_items;
  expect(items[0]).toMatchObject({
    variant_id: "v1", quantity: 1, unit_price: 270, line_total: 270, mrp: 349, price_before_discount: 300, discount_percent: 10,
  });
});

test("on his own bill: what he paid, with that bill's Disc %", async ({ page, backend }) => {
  const row = await open(page, backend, soldLine("cust-1", { discount_percent: 25, line_total: 225, per_qty_net_amount: 225, net_after_discount: 225 }));
  await expect(row.getByTestId("sale-return-line-price")).toContainText("₹300.00");
  await expect(row.getByTestId("sale-return-line-disc")).toHaveValue("25");
  await expect(row).toContainText("₹225.00");
});

test("barcode scanned before his brand discounts have loaded still gets the discount", async ({ page, backend }) => {
  // A slow network: his brand-wise discounts arrive 3 s after the customer is picked.
  const row = await open(page, backend, soldLine("cust-other"), async () => {
    await page.route(/\/rest\/v1\/customer_brand_discounts/, async (route) => {
      await new Promise((r) => setTimeout(r, 3000));
      await route.fallback();
    });
  });
  await expect(row.getByTestId("sale-return-line-disc")).toHaveValue("20");
  await expect(row).toContainText("₹240.00");
});
