import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Order Dashboard (Dec 2026): the order time shows under the date, and the Order No opens
 * a History window with every change and its time (like the Sale Bill history).
 */
const order = {
  id: "so-h1", organization_id: E2E_ORG_ID, order_number: "SO/26-27/3", order_date: "2026-12-17",
  customer_id: null, customer_name: "VIHAN SHOES NEW PANVEL", customer_phone: "9769226606",
  net_amount: 34885.66, gross_amount: 34885.66, gst_amount: 0, status: "partial", deleted_at: null,
  customer_accepted: true, acceptance_status: "accepted", dispatch_status: null, salesman: "RAVI",
  created_at: "2026-12-17T05:42:00Z", updated_at: "2026-12-17T09:15:00Z",
  sale_order_items: [{ order_qty: 38, fulfilled_qty: 10, pending_qty: 28 }],
};

test("order time under the date; Order No opens the history window with each change", async ({ page, backend }) => {
  backend.addRows("sale_orders", [order]);
  backend.addRows("sale_order_items", [
    { id: "i1", order_id: "so-h1", product_name: "CAMPUS RUNNER", size: "8", color: "BLACK", order_qty: 20, fulfilled_qty: 10, pending_qty: 10, unit_price: 899, discount_percent: 0, line_total: 17980, deleted_at: null, created_at: "2026-12-17T05:42:00Z" },
    { id: "i2", order_id: "so-h1", product_name: "BINGO VELCRO", size: "11X1", color: "NAVY", order_qty: 18, fulfilled_qty: 0, pending_qty: 18, unit_price: 939.2, discount_percent: 0, line_total: 16905.66, deleted_at: null, created_at: "2026-12-17T05:42:00Z" },
  ]);
  backend.addRows("audit_logs", [
    { id: "a1", organization_id: E2E_ORG_ID, entity_type: "sale_order", entity_id: "so-h1", action: "SALE_ORDER_CREATED", created_at: "2026-12-17T05:42:00Z", user_email: "ravi@shop.in", new_values: { net_amount: 31290 } },
    { id: "a2", organization_id: E2E_ORG_ID, entity_type: "sale_order", entity_id: "so-h1", action: "SALE_ORDER_UPDATED", created_at: "2026-12-17T07:10:00Z", user_email: "owner@shop.in", old_values: { net_amount: 31290 }, new_values: { net_amount: 34885.66 } },
    { id: "a3", organization_id: E2E_ORG_ID, entity_type: "sale_order", entity_id: "so-h1", action: "SALE_ORDER_ITEMS_EDITED", created_at: "2026-12-17T07:10:01Z", user_email: "owner@shop.in", new_values: { item_changes: ["Added: BINGO VELCRO (NAVY 11X1) x 4 @ ₹939.2", "CAMPUS RUNNER (BLACK 8): qty 16 → 20"] } },
    { id: "a4", organization_id: E2E_ORG_ID, entity_type: "sale_order", entity_id: "so-h1", action: "SALE_ORDER_ACCEPTANCE", created_at: "2026-12-17T07:30:00Z", user_email: "owner@shop.in", old_values: { acceptance_status: null }, new_values: { acceptance_status: "accepted" } },
    { id: "a5", organization_id: E2E_ORG_ID, entity_type: "sale_order", entity_id: "so-h1", action: "SALE_ORDER_STATUS", created_at: "2026-12-17T09:15:00Z", user_email: "owner@shop.in", old_values: { status: "pending" }, new_values: { status: "partial" } },
  ]);
  backend.addRows("sales", [
    { id: "s1", organization_id: E2E_ORG_ID, sale_number: "INV/26-27/3", net_amount: 8990, created_at: "2026-12-17T09:15:00Z", sale_date: "2026-12-17", notes: "Converted from Sale Order SO/26-27/3", is_cancelled: false, deleted_at: null },
    { id: "s2", organization_id: E2E_ORG_ID, sale_number: "INV/26-27/9", net_amount: 500, created_at: "2026-12-17T10:00:00Z", sale_date: "2026-12-17", notes: "Converted from Sale Order SO/26-27/30", is_cancelled: false, deleted_at: null },
  ]);

  await page.goto(`/${E2E_ORG_SLUG}/sale-order-dashboard`);
  const time = page.getByTestId("sale-order-time").filter({ visible: true }).first();
  await expect(time).toHaveText(/\d{2}:\d{2} (AM|PM)/, { timeout: 60_000 });

  await page.getByTestId("sale-order-history-open").filter({ visible: true }).first().click();
  const timeline = page.getByTestId("sale-order-history-timeline");
  await expect(timeline).toContainText("Order Created", { timeout: 30_000 });
  await expect(timeline).toContainText("By: ravi@shop.in");
  await expect(timeline).toContainText("Order Edited");
  await expect(timeline).toContainText("amount: ₹31,290.00 → ₹34,885.66");
  await expect(timeline).toContainText("CAMPUS RUNNER (BLACK 8): qty 16 → 20");
  await expect(timeline).toContainText("Order Accepted");
  await expect(timeline).toContainText("Status: Partly billed");
  await expect(timeline).toContainText("Sale Bill INV/26-27/3");
  await expect(timeline).not.toContainText("INV/26-27/9");
  if (process.env.SO_HISTORY_SHOTS) {
    await page.screenshot({ path: process.env.SO_HISTORY_SHOTS + "/history.png" });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("sale-order-history-dialog")).toHaveCount(0);
    await page.screenshot({ path: process.env.SO_HISTORY_SHOTS + "/list.png", clip: { x: 340, y: 180, width: 1260, height: 290 } });
  }
});
