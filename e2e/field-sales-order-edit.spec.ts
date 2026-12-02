import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales (Dec 2026): a saved order can be changed (products added or removed) until the shop
 * accepts or bills it. Edit order on the order's page opens it in the order screen; Save sends
 * the new lines and totals in one call (salesman_update_sale_order, SQL 110).
 */
const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60000).toISOString();
const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "SHREE GANESH GARMENTS", phone: "9822012345", address: "Laxmi Road", opening_balance: 0, deleted_at: null, status: "active" };
const pul = { id: "p1", organization_id: E2E_ORG_ID, product_name: "PUL206", brand: "PUMA STYLE", category: "FOOTWEAR", style: null, color: null, gst_per: 5, size_group_id: null, image_url: null, product_type: "goods", status: "active", deleted_at: null };
const tom = { ...pul, id: "p2", product_name: "TOM100" };
const variant = (id: string, product: typeof pul, size: string) => ({
  id, product_id: product.id, organization_id: E2E_ORG_ID, size, color: "BK", barcode: `9${id}`, sale_price: 499, mrp: 699, pur_price: 300, stock_qty: 20, active: true, deleted_at: null,
});
const order = (over: Record<string, unknown> = {}) => ({
  id: "o1", organization_id: E2E_ORG_ID, order_number: "SO/26-27/1975", customer_id: "c1", customer_name: "SHREE GANESH GARMENTS", customer_phone: "9822012345",
  customer_address: "Laxmi Road", net_amount: 2495, gross_amount: 2495, gst_amount: 118.81, status: "pending", created_by: E2E_USER_ID, order_date: iso(10),
  created_at: iso(10), deleted_at: null, notes: "", acceptance_status: null, customer_accepted: false, salesman: "javed@shop.in", ...over,
});
const line = (id: string, product: typeof pul, variantId: string, size: string, qty: number) => ({
  id, order_id: "o1", product_id: product.id, variant_id: variantId, product_name: product.product_name, size, color: "BK", barcode: `9${variantId}`,
  order_qty: qty, pending_qty: qty, fulfilled_qty: 0, unit_price: 499, mrp: 699, discount_percent: 0, gst_percent: 5, line_total: 499 * qty, deleted_at: null,
});

function setup(backend: import("./support/mockBackend").MockBackend, orderOver: Record<string, unknown> = {}) {
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer])
    .addRows("sale_orders", [order(orderOver)])
    .addRows("sale_order_items", [line("l1", pul, "v-3", "3", 2), line("l2", pul, "v-4", "4", 1), line("l3", tom, "v-t", "7", 2)])
    .addRows("products", [pul, tom])
    .addRows("product_variants", [variant("v-3", pul, "3"), variant("v-4", pul, "4"), variant("v-t", tom, "7")]);
  backend.onRpc("salesman_update_sale_order", () => ({ success: true, order_id: "o1", lines: 2 }));
}

test.use({ viewport: { width: 360, height: 760 } });

test("Field Sales: edit a pending order, remove a product, save in one call", async ({ page, backend }) => {
  setup(backend);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/o1`);
  await page.getByTestId("fs-order-edit").click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/salesman\/order\/o1\/edit$/);

  const entry = page.getByTestId("fs-order-entry");
  await expect(entry).toContainText("Edit Order");
  await expect(entry).toContainText("SO/26-27/1975");
  await expect(page.getByTestId("fs-customer-card")).toContainText("SHREE GANESH GARMENTS");
  await expect(page.getByTestId("fs-order-group")).toHaveCount(2);
  // No "Unsaved order" question and no new order number while a saved order is edited.
  expect(backend.rpcCalls("peek_sale_order_number")).toHaveLength(0);

  await page.getByRole("button", { name: "Remove TOM100" }).click();
  await expect(page.getByTestId("fs-order-group")).toHaveCount(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect.poll(() => backend.rpcCalls("salesman_update_sale_order").length).toBe(1);
  const call = backend.rpcCalls("salesman_update_sale_order")[0] as {
    p_order_id: string;
    p_header: { net_amount: number };
    p_lines: Array<{ product_name: string; size: string; order_qty: number; variant_id: string }>;
  };
  expect(call.p_order_id).toBe("o1");
  expect(call.p_lines.map((l) => [l.product_name, l.size, l.order_qty, l.variant_id])).toEqual([
    ["PUL206", "3", 2, "v-3"],
    ["PUL206", "4", 1, "v-4"],
  ]);
  expect(call.p_header.net_amount).toBe(1497);
  // Nothing new was made: no second order, no new lines written from the app.
  expect(backend.calls.filter((c) => c.kind === "insert" && (c.name === "sale_orders" || c.name === "sale_order_items"))).toHaveLength(0);
  await expect(page).toHaveURL(/\/salesman\/order\/o1$/);
});

test("Field Sales: an order the shop accepted has no Edit, and its edit link goes back", async ({ page, backend }) => {
  setup(backend, { acceptance_status: "accepted", customer_accepted: true });
  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/o1`);
  await expect(page.getByText("SO/26-27/1975").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("fs-order-edit")).toHaveCount(0);

  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/o1/edit`);
  await expect(page).toHaveURL(/\/salesman\/order\/o1$/, { timeout: 60_000 });
  expect(backend.rpcCalls("salesman_update_sale_order")).toHaveLength(0);
});
