import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sales → Dispatch also lists Sale Bills made without a sale order, when Settings → Sale →
 * "Dispatch Sale Bills too" is on. POS bills and bills made for an order do not show as bills.
 */
const saleBase = {
  organization_id: E2E_ORG_ID, customer_id: null, deleted_at: null, is_cancelled: false, salesman: "RAJU",
  dispatch_staff: null, dispatch_started_at: null, delivered_at: null,
};
const sales = [
  {
    ...saleBase, id: "bill-1", sale_number: "INV/26-27/101", sale_date: "2026-12-03T10:00:00+05:30", sale_type: "sale_invoice",
    customer_name: "SHREE TRADERS", customer_phone: "9822000001", net_amount: 12400, total_qty: 8, delivery_status: "undelivered",
  },
  {
    ...saleBase, id: "bill-from-order", sale_number: "INV/26-27/88", sale_date: "2026-12-02T10:00:00+05:30", sale_type: "sale_invoice",
    customer_name: "MILAN SHOES", customer_phone: "9820567827", net_amount: 18450, total_qty: 18, delivery_status: "undelivered",
  },
  {
    ...saleBase, id: "pos-1", sale_number: "POS/26-27/900", sale_date: "2026-12-03T11:00:00+05:30", sale_type: "pos",
    customer_name: "COUNTER", customer_phone: null, net_amount: 999, total_qty: 1, delivery_status: "undelivered",
  },
];
const order = {
  id: "so-1", organization_id: E2E_ORG_ID, order_number: "SO/26-27/31", order_date: "2026-12-02", customer_id: null,
  customer_name: "MILAN SHOES", customer_phone: "9820567827", net_amount: 18450, status: "invoiced", salesman: "RAJU",
  customer_accepted: true, acceptance_status: "accepted", dispatch_status: "pending", dispatch_staff: null,
  dispatch_started_at: null, delivered_at: null, deleted_at: null, invoiced_sale_id: "bill-from-order",
  invoiced_sale_number: "INV/26-27/88", created_at: "2026-12-02T09:00:00Z", sale_order_items: [{ order_qty: 18 }],
};
const billLines = [
  { id: "si-1", sale_id: "bill-1", product_name: "MR50", color: "BK", size: "8", barcode: "200001", quantity: 5, deleted_at: null },
  { id: "si-2", sale_id: "bill-1", product_name: "MR50", color: "BK", size: "9", barcode: "200002", quantity: 3, deleted_at: null },
];

test("Dispatch lists a Sale Bill made without an order: items, Start with staff, Delivered", async ({ page, backend }) => {
  Object.assign(backend.tables.settings[0], { sale_settings: { dispatch_sale_bills_from: "2026-12-01" } });
  backend.keepInserts("sales");
  backend.honourInFilters("sale_orders");
  backend
    .addRows("sales", sales)
    .addRows("sale_orders", [order])
    .addRows("sale_items", billLines)
    .addRows("employees", [
      { id: "emp-1", organization_id: E2E_ORG_ID, employee_name: "RAMESH", designation: "Packer", status: "active", deleted_at: null },
    ]);

  await page.goto(`/${E2E_ORG_SLUG}/dispatch`);
  await expect(page.getByRole("heading", { name: "Dispatch" }).filter({ visible: true })).toBeVisible({ timeout: 60_000 });

  const rows = page.getByTestId("dispatch-row").filter({ visible: true });
  const bill = rows.filter({ hasText: "INV/26-27/101" });
  await expect(bill).toBeVisible();
  await expect(bill.getByTestId("dispatch-direct-bill")).toHaveText("Sale Bill (no order)");
  await expect(bill.getByTestId("dispatch-bill-no")).toHaveText("INV/26-27/101");
  await expect(bill.getByTestId("dispatch-status")).toHaveText("Pending");
  // The order's bill stays on the order's row; POS bills never show.
  await expect(rows.filter({ hasText: "SO/26-27/31" })).toBeVisible();
  await expect(rows.getByTestId("dispatch-direct-bill")).toHaveCount(1);
  await expect(rows.filter({ hasText: "POS/26-27/900" })).toHaveCount(0);

  // Check the bill's items.
  await bill.getByRole("button", { name: "Show items INV/26-27/101" }).click();
  const items = page.getByTestId("dispatch-items").filter({ visible: true });
  await expect(items.locator("tbody tr")).toHaveCount(2);
  await expect(items).toContainText("200002");

  // Pack, then Next: Dispatch from the Packing tab.
  await bill.getByRole("button", { name: "Pack INV/26-27/101" }).click();
  const pack = page.getByRole("dialog", { name: "Pack" });
  await pack.getByLabel("No. of cartons").fill("2");
  await pack.getByTestId("dispatch-pack-save").click();
  await page.getByTestId("dispatch-tab-packing").filter({ visible: true }).click();
  await expect(bill.getByTestId("dispatch-status")).toHaveText("Packed");
  await bill.getByRole("button", { name: "Start dispatch INV/26-27/101" }).click();
  const dialog = page.getByRole("dialog", { name: "Start dispatch" });
  await dialog.getByLabel("Dispatch staff").fill("ramesh");
  await dialog.getByRole("button", { name: "Start" }).click();
  const salesUpdates = () =>
    backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("sales") && "delivery_status" in (c.body as object));
  const packUpdate = backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("sales") && "b2b_details" in (c.body as object)).at(-1);
  expect((packUpdate?.body as { b2b_details?: Record<string, unknown> })?.b2b_details).toMatchObject({ cartons: 2 });
  await expect.poll(() => salesUpdates().length).toBe(1);
  const start = salesUpdates()[0].body as Record<string, unknown>;
  expect(start).toMatchObject({ delivery_status: "in_process", dispatch_staff: "RAMESH", dispatch_staff_id: "emp-1" });
  expect(typeof start.dispatch_started_at).toBe("string");
  expect(backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("sale_orders"))).toHaveLength(0);

  // Dispatching tab → Delivered.
  await page.getByTestId("dispatch-tab-in_process").filter({ visible: true }).click();
  const moving = rows.filter({ hasText: "INV/26-27/101" });
  await expect(moving.getByTestId("dispatch-status")).toHaveText("Dispatching");
  await expect(moving.getByTestId("dispatch-staff")).toContainText("RAMESH");
  await moving.getByRole("button", { name: "Mark delivered INV/26-27/101" }).click();
  await expect.poll(() => salesUpdates().length).toBe(2);
  const delivered = salesUpdates()[1].body as Record<string, unknown>;
  expect(delivered).toMatchObject({ delivery_status: "delivered" });
  expect(typeof delivered.delivered_at).toBe("string");
});

test("Dispatch shows no Sale Bills while the option is off", async ({ page, backend }) => {
  backend.addRows("sales", sales).addRows("sale_orders", [order]);
  await page.goto(`/${E2E_ORG_SLUG}/dispatch`);
  await expect(page.getByRole("heading", { name: "Dispatch" }).filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  const rows = page.getByTestId("dispatch-row").filter({ visible: true });
  await expect(rows.filter({ hasText: "SO/26-27/31" })).toBeVisible();
  await expect(rows.getByTestId("dispatch-direct-bill")).toHaveCount(0);
  await expect(rows.filter({ hasText: "INV/26-27/101" })).toHaveCount(0);
});
