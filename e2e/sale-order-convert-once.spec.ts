import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Review B9 (Dec 2026): Sale Order → "Convert to Sale Bill" saved the bill, then its lines, then
 * the order's quantities, each as its own request. A failure in between left a bill with no
 * items, or the order still pending so it was billed again (stock out twice). Now the order is
 * read again and its quantities are taken first, and the bill and its lines are one save.
 */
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
  id: "so-1", organization_id: E2E_ORG_ID, order_number: "SO/26-27/2017", order_date: "2026-11-25", customer_id: null,
  customer_name: "MILAN SHOES", customer_phone: "9820567827", net_amount: 1497, gross_amount: 1497, gst_amount: 0,
  tax_type: "inclusive", salesman: "RAJU", status: "pending", deleted_at: null, created_at: "2026-11-25T09:00:00Z",
  sale_order_items: [line],
};

function seed(backend: import("./support/mockBackend").MockBackend) {
  backend
    .addRows("sale_orders", [{ ...order }])
    .addRows("sale_order_items", [{ ...line }])
    .addRows("products", [product])
    .addRows("product_variants", [variant])
    .onRpc("generate_sale_number_atomic", () => "INV/26-27/101")
    .onRpc("save_sale_with_items_atomic", (body) => ({
      sale: { id: "sale-101", sale_number: "INV/26-27/101", sale_date: "2026-12-07T10:00:00Z", net_amount: 1497 },
      items_inserted: (body.p_items as unknown[]).length,
    }));
}

async function openConvert(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/sale-order-dashboard`);
  const row = page.locator("tr", { hasText: "SO/26-27/2017" }).filter({ visible: true });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByTitle("Convert to Sale Bill").click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Convert to Sale Bill" });
  const create = dialog.getByRole("button", { name: "Create Sale Bill" });
  await expect(create).toBeEnabled();
  return { dialog, create };
}

test("Convert to Sale Bill: the order's quantities are taken first, then the bill and its lines in one save", async ({ page, backend }) => {
  seed(backend);
  const { create } = await openConvert(page);
  await create.click();
  await expect(page.getByText("Sale Bill INV/26-27/101 created from order", { exact: true }).first()).toBeVisible();

  const kinds = backend.calls
    .filter((c) => ["sale_order_items", "sales", "sale_items", "sale_orders", "save_sale_with_items_atomic"].includes(c.name))
    .map((c) => `${c.kind}:${c.name}`);
  // Order line first, then one save for the bill (no separate sales / sale_items inserts), then the status.
  expect(kinds).toEqual(["update:sale_order_items", "rpc:save_sale_with_items_atomic", "update:sale_orders"]);
  const lineUpdate = backend.calls.find((c) => c.kind === "update" && c.name === "sale_order_items")!;
  expect(lineUpdate.body).toEqual({ pending_qty: 0, fulfilled_qty: 3 });
  const save = backend.rpcCalls("save_sale_with_items_atomic")[0];
  expect((save.p_items as Array<{ quantity: number }>)[0].quantity).toBe(3);
  expect(backend.calls.find((c) => c.kind === "update" && c.name === "sale_orders")?.body).toEqual({ status: "confirmed" });
  // SQL 224: the bill remembers which order lines it took, so deleting it gives the qty back.
  const link = backend.rpcCalls("link_sale_to_order_lines")[0];
  expect(link.p_links).toEqual([expect.objectContaining({ qty: 3 })]);
});

test("Convert to Sale Bill: an order converted on another screen meanwhile is not billed again", async ({ page, backend }) => {
  seed(backend);
  const { create } = await openConvert(page);
  // Another screen converts the order while this dialog is open.
  Object.assign(backend.tables.sale_orders[0], { status: "confirmed" });
  Object.assign(backend.tables.sale_order_items[0], { pending_qty: 0, fulfilled_qty: 3 });
  await create.click();
  await expect(page.getByText(/already converted or closed on another screen/)).toBeVisible();
  expect(backend.rpcCalls("save_sale_with_items_atomic")).toHaveLength(0);
  expect(backend.rpcCalls("generate_sale_number_atomic")).toHaveLength(0);
  expect(backend.calls.filter((c) => c.kind !== "rpc" && ["sales", "sale_items", "sale_order_items"].includes(c.name))).toHaveLength(0);
});

test("Convert to Sale Bill with Allow Sale Without Stock on bills the full pending qty", async ({ page, backend }) => {
  seed(backend);
  Object.assign(backend.tables.product_variants[0], { stock_qty: 1 });
  Object.assign(backend.tables.settings[0], { sale_settings: { allow_negative_stock_sale: true } });
  const { dialog, create } = await openConvert(page);
  await expect(dialog.getByTestId("conversion-negative-stock")).toHaveText("Negative stock (-2)");
  await create.click();
  await expect(page.getByText("Sale Bill INV/26-27/101 created from order", { exact: true }).first()).toBeVisible();
  const save = backend.rpcCalls("save_sale_with_items_atomic")[0];
  expect((save.p_items as Array<{ quantity: number }>)[0].quantity).toBe(3);
  expect(backend.calls.find((c) => c.kind === "update" && c.name === "sale_order_items")?.body).toEqual({ pending_qty: 0, fulfilled_qty: 3 });
});

test("Convert to Sale Bill with Allow Sale Without Stock off still stops at stock", async ({ page, backend }) => {
  seed(backend);
  Object.assign(backend.tables.product_variants[0], { stock_qty: 1 });
  const { create } = await openConvert(page);
  await create.click();
  await expect(page.getByText("Sale Bill INV/26-27/101 created from order", { exact: true }).first()).toBeVisible();
  const save = backend.rpcCalls("save_sale_with_items_atomic")[0];
  expect((save.p_items as Array<{ quantity: number }>)[0].quantity).toBe(1);
});
