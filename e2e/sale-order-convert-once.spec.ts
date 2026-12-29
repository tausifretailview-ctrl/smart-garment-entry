import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Order → "Convert to Sale Bill" (Tausif, 29 Dec 2026): the click opens the Sale Bill page
 * with the customer, salesman and the order's pending items. Nothing is saved until the shop
 * presses Save there; then the order's qty and status follow what the saved bill holds.
 * Review B9 still holds: an order converted on another screen meanwhile is not billed again.
 */
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "MILAN SHOES", phone: "9820567827", opening_balance: 0, deleted_at: null };
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "MR50", brand: "A WALK", category: "SHOES", style: null, color: "BK",
  hsn_code: "6403", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "8", color: "BK", barcode: "200001",
  sale_price: 499, mrp: 699, pur_price: 300, stock_qty: 10, active: true, deleted_at: null,
};
const line = {
  id: "soi-1", order_id: "so-1", organization_id: E2E_ORG_ID, product_id: "p1", variant_id: "v1", product_name: "MR50", size: "8",
  color: "BK", barcode: "200001", order_qty: 3, pending_qty: 3, fulfilled_qty: 0, unit_price: 499, mrp: 699, discount_percent: 0,
  gst_percent: 5, hsn_code: "6403", uom: "NOS", deleted_at: null, created_at: "2026-11-25T09:00:00Z",
};
const order = {
  id: "so-1", organization_id: E2E_ORG_ID, order_number: "SO/26-27/2017", order_date: "2026-11-25", customer_id: "cust-1",
  customer_name: "MILAN SHOES", customer_phone: "9820567827", net_amount: 1497, gross_amount: 1497, gst_amount: 0,
  tax_type: "inclusive", salesman: "RAJU", status: "pending", deleted_at: null, created_at: "2026-11-25T09:00:00Z",
  sale_order_items: [line],
};

function seed(backend: import("./support/mockBackend").MockBackend) {
  backend
    .addRows("customers", [customer])
    .addRows("sale_orders", [{ ...order }])
    .addRows("sale_order_items", [{ ...line }])
    .addRows("products", [product])
    .addRows("product_variants", [{ ...variant, products: product }])
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, employee_name: "RAJU", status: "active", deleted_at: null }])
    .onRpc("save_sale_with_items_numbered", (args) => ({
      sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-101", sale_number: "INV/26-27/101" },
      items_inserted: (args.p_items as unknown[]).length,
      settled: true,
    }));
}

async function convertToSaleBill(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/sale-order-dashboard`);
  const row = page.locator("tr", { hasText: "SO/26-27/2017" }).filter({ visible: true });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByTitle("Convert to Sale Bill").click();
  await expect(page).toHaveURL(/sales-invoice/, { timeout: 30_000 });
  await expect(page.getByText("SO/26-27/2017 loaded").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("tr", { hasText: "200001" }).filter({ visible: true })).toHaveCount(1);
}

const saveCalls = (backend: import("./support/mockBackend").MockBackend) => backend.rpcCalls("save_sale_with_items_numbered");

test("Convert to Sale Bill opens the Sale Bill page filled from the order; the order is updated only on Save", async ({ page, backend }) => {
  seed(backend);
  await convertToSaleBill(page);
  // Nothing saved yet: no bill, the order untouched.
  expect(saveCalls(backend)).toHaveLength(0);
  expect(backend.calls.filter((c) => c.kind === "update" && ["sale_order_items", "sale_orders"].includes(c.name))).toHaveLength(0);
  await expect(page.getByTestId("sale-bill-order-no")).toContainText("SO/26-27/2017");

  await page.keyboard.press("Control+s");
  await expect(page.getByRole("alertdialog", { name: "Print Invoice?" })).toBeVisible();
  const [save] = saveCalls(backend) as Array<{ p_sale: Record<string, unknown>; p_items: Array<{ quantity: number }> }>;
  expect(save.p_sale).toMatchObject({ customer_id: "cust-1", salesman: "RAJU" });
  expect(save.p_items[0].quantity).toBe(3);
  await expect
    .poll(() => backend.calls.find((c) => c.kind === "update" && c.name === "sale_order_items")?.body)
    .toEqual({ pending_qty: 0, fulfilled_qty: 3 });
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name === "sale_orders").map((c) => c.body))
    .toContainEqual({ status: "confirmed" });
  // Not the hand-linked "Invoiced" status: the qty-based convert status is kept.
  expect(backend.calls.filter((c) => c.kind === "update" && c.name === "sale_orders").map((c) => c.body)).not.toContainEqual(
    expect.objectContaining({ status: "invoiced" }),
  );
  // SQL 224: the bill remembers which order lines it took, so deleting it gives the qty back.
  await expect.poll(() => backend.rpcCalls("link_sale_to_order_lines")[0]?.p_links).toEqual([expect.objectContaining({ qty: 3 })]);
});

test("Convert to Sale Bill: an order converted on another screen before Save is not billed again", async ({ page, backend }) => {
  seed(backend);
  await convertToSaleBill(page);
  Object.assign(backend.tables.sale_orders[0], { status: "confirmed" });
  Object.assign(backend.tables.sale_order_items[0], { pending_qty: 0, fulfilled_qty: 3 });
  await page.keyboard.press("Control+s");
  // The Sale Order No. check (or the order re-read, for merged orders) stops the save.
  await expect(page.getByText(/Sale order already billed|already converted or closed on another screen/).first()).toBeVisible();
  expect(saveCalls(backend)).toHaveLength(0);
});

test("Convert to Sale Bill with Allow Sale Without Stock off loads only the qty in stock; the rest stays pending", async ({ page, backend }) => {
  seed(backend);
  Object.assign(backend.tables.product_variants[0], { stock_qty: 1 });
  await convertToSaleBill(page);
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("alertdialog", { name: "Print Invoice?" })).toBeVisible();
  const [save] = saveCalls(backend) as Array<{ p_items: Array<{ quantity: number }> }>;
  expect(save.p_items[0].quantity).toBe(1);
  await expect
    .poll(() => backend.calls.find((c) => c.kind === "update" && c.name === "sale_order_items")?.body)
    .toEqual({ pending_qty: 2, fulfilled_qty: 1 });
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name === "sale_orders").map((c) => c.body))
    .toContainEqual({ status: "partial" });
});

test("Convert to Sale Bill with Allow Sale Without Stock on loads the full pending qty", async ({ page, backend }) => {
  seed(backend);
  Object.assign(backend.tables.product_variants[0], { stock_qty: 1 });
  Object.assign(backend.tables.settings[0], { sale_settings: { allow_negative_stock_sale: true } });
  await convertToSaleBill(page);
  const qtyBox = page.locator("tr", { hasText: "200001" }).filter({ visible: true }).locator("input[type=number]").first();
  await expect(qtyBox).toHaveValue("3");
});
