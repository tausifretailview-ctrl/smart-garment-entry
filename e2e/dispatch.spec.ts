import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sales → Dispatch (Nov 2026): accepted sale orders. Check the items, download them, Start with
 * the staff who dispatches, then Delivered.
 * Dec 2026: only orders with a Sale Bill show, and Pack (boxes / cartons / rolls) comes before
 * Next: Dispatch.
 */
const base = {
  organization_id: E2E_ORG_ID, customer_id: null, gross_amount: 0, gst_amount: 0, deleted_at: null,
  discount_amount: 0, flat_discount_amount: 0, flat_discount_percent: 0, round_off: 0, tax_type: "inclusive",
  customer_accepted: true, acceptance_status: "accepted", salesman: "RAJU", status: "invoiced",
  dispatch_staff: null, dispatch_started_at: null, delivered_at: null,
};
const orders = [
  {
    ...base, id: "so-1", order_number: "SO/26-27/31", order_date: "2026-11-27", customer_name: "MILAN SHOES", customer_phone: "9820567827",
    net_amount: 18450, dispatch_status: "pending", invoiced_sale_number: "INV/26-27/88", created_at: "2026-11-27T09:00:00Z",
    sale_order_items: [{ order_qty: 12 }, { order_qty: 6 }], dispatch_details: null,
  },
  {
    // Accepted but no Sale Bill yet: not on Dispatch.
    ...base, id: "so-3", order_number: "SO/26-27/32", order_date: "2026-11-28", customer_name: "NOT BILLED", customer_phone: "9000000001",
    net_amount: 500, status: "pending", dispatch_status: "pending", created_at: "2026-11-28T09:00:00Z", sale_order_items: [{ order_qty: 1 }],
  },
  {
    ...base, id: "so-2", order_number: "SO/26-27/30", order_date: "2026-11-26", customer_name: "STEP IN", customer_phone: "9000000000",
    net_amount: 9200, dispatch_status: "in_process", dispatch_staff: "SURESH", dispatch_started_at: "2026-11-27T10:00:00Z",
    created_at: "2026-11-26T09:00:00Z", sale_order_items: [{ order_qty: 10 }],
  },
];
const lines = [
  { id: "l1", order_id: "so-1", product_name: "MR50", color: "BK", size: "8", barcode: "200001", order_qty: 12, created_at: "2026-11-27T09:00:00Z" },
  { id: "l2", order_id: "so-1", product_name: "MR50", color: "BK", size: "9", barcode: "200002", order_qty: 6, created_at: "2026-11-27T09:00:01Z" },
];

test("Dispatch: accepted orders; items, Start with staff, Delivered", async ({ page, backend }) => {
  backend.keepInserts("sale_orders");
  backend.honourInFilters("sale_orders");
  backend
    .addRows("sale_orders", orders)
    .addRows("sale_order_items", lines)
    .addRows("employees", [
      { id: "emp-1", organization_id: E2E_ORG_ID, employee_name: "RAMESH", designation: "Packer", status: "active", deleted_at: null },
    ]);

  await page.goto(`/${E2E_ORG_SLUG}/dispatch`);
  await expect(page.getByRole("heading", { name: "Dispatch" }).filter({ visible: true })).toBeVisible({ timeout: 60_000 });

  // Pending tab: the accepted order with its quantity and bill number.
  const row = page.getByTestId("dispatch-row").filter({ visible: true }).filter({ hasText: "SO/26-27/31" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("18");
  await expect(row.getByTestId("dispatch-bill-no")).toHaveText("INV/26-27/88");
  await expect(row.getByTestId("dispatch-status")).toHaveText("Pending");

  // Check the items.
  await row.getByRole("button", { name: "Show items SO/26-27/31" }).click();
  const items = page.getByTestId("dispatch-items").filter({ visible: true });
  await expect(items).toContainText("MR50");
  await expect(items.locator("tbody tr")).toHaveCount(2);

  await expect(page.getByTestId("dispatch-row").filter({ visible: true }).filter({ hasText: "SO/26-27/32" })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Start dispatch SO/26-27/31" })).toHaveCount(0);

  // Pack: cartons and bundles (no boxes / packed by any more), then it moves to the Packing tab.
  await row.getByRole("button", { name: "Pack SO/26-27/31" }).click();
  const pack = page.getByRole("dialog", { name: "Pack" });
  await pack.getByLabel("No. of cartons").fill("3");
  await expect(pack.getByLabel("No. of boxes")).toHaveCount(0);
  await expect(pack.getByLabel("Packed by")).toHaveCount(0);
  await pack.getByLabel("No. of bundles").fill("2");
  await pack.getByTestId("dispatch-pack-save").click();
  const orderUpdates = () => backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("sale_orders"));
  await expect.poll(() => orderUpdates().length).toBeGreaterThanOrEqual(2);
  const packed = orderUpdates().at(-1)!.body as { dispatch_details: Record<string, unknown> };
  expect(packed.dispatch_details).toMatchObject({ cartons: 3, rolls: 2 });
  expect(typeof packed.dispatch_details.packed_at).toBe("string");
  const packCalls = orderUpdates().length;

  await page.getByTestId("dispatch-tab-packing").filter({ visible: true }).click();
  await expect(row.getByTestId("dispatch-status")).toHaveText("Packed");

  // Next: Dispatch, pick the staff.
  await row.getByRole("button", { name: "Start dispatch SO/26-27/31" }).click();
  const dialog = page.getByRole("dialog", { name: "Start dispatch" });
  await dialog.getByLabel("Dispatch staff").fill("ramesh");
  await dialog.getByRole("button", { name: "Start" }).click();
  await expect.poll(() => orderUpdates().length).toBe(packCalls + 1);
  const start = orderUpdates().at(-1)!.body as Record<string, unknown>;
  expect(start).toMatchObject({ dispatch_status: "in_process", dispatch_staff: "RAMESH", dispatch_staff_id: "emp-1" });
  expect(typeof start.dispatch_started_at).toBe("string");

  // Dispatching tab: mark the other order delivered.
  await page.getByTestId("dispatch-tab-in_process").filter({ visible: true }).click();
  const row2 = page.getByTestId("dispatch-row").filter({ visible: true }).filter({ hasText: "SO/26-27/30" });
  await expect(row2.getByTestId("dispatch-staff")).toContainText("SURESH");
  await expect(row2.getByTestId("dispatch-status")).toHaveText("Dispatching");
  await row2.getByRole("button", { name: "Mark delivered SO/26-27/30" }).click();
  await expect.poll(() => orderUpdates().length).toBe(packCalls + 2);
  const delivered = orderUpdates().at(-1)!.body as Record<string, unknown>;
  expect(delivered).toMatchObject({ dispatch_status: "delivered" });
  expect(typeof delivered.delivered_at).toBe("string");

  // Delivered tab; Download opens the sale order print / PDF.
  await page.getByTestId("dispatch-tab-delivered").filter({ visible: true }).click();
  await expect(row2.getByTestId("dispatch-status")).toHaveText("Delivered");
  await row2.getByRole("button", { name: "Download SO/26-27/30" }).click();
  await expect(page.getByRole("alertdialog").filter({ hasText: /Download PDF|Print/ }).first()).toBeVisible({ timeout: 15_000 });
});
