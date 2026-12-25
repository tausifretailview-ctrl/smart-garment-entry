import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Order Dashboard (Dec 2026, ARK COLLECTION): a partly billed order shows "N short" under
 * Billed; it opens the row with only the short lines. Print / Download PDF asks whether to print
 * the pending (short) items, the billed items or the full order.
 */
const order = {
  id: "so-s1", organization_id: E2E_ORG_ID, order_number: "SO/26-27/1", order_date: "2026-12-23",
  customer_id: null, customer_name: "YD SALES ENTERPRISES LLP", customer_phone: "8619421689",
  net_amount: 2810, gross_amount: 2810, gst_amount: 0, discount_amount: 0, flat_discount_amount: 0, round_off: 0,
  status: "partial", deleted_at: null, customer_accepted: true, acceptance_status: "accepted", dispatch_status: null,
  created_at: "2026-12-23T11:00:00Z", updated_at: "2026-12-25T08:33:00Z",
};
const items = [
  { id: "l1", order_id: "so-s1", product_name: "NIKE COURT LEGACY CNVS", size: "10", color: "WHITE/BLACK", order_qty: 6, fulfilled_qty: 4, pending_qty: 2, unit_price: 200, discount_percent: 0, line_total: 1200, deleted_at: null, created_at: "2026-12-23T11:00:00Z" },
  { id: "l2", order_id: "so-s1", product_name: "NIKE DUNK LOW RETRO", size: "10", color: "WHITE/GRYFOG", order_qty: 3, fulfilled_qty: 2, pending_qty: 1, unit_price: 220, discount_percent: 0, line_total: 660, deleted_at: null, created_at: "2026-12-23T11:00:01Z" },
  { id: "l3", order_id: "so-s1", product_name: "NIKE CROSS TRAINER LOW", size: "9", color: "WHITE/BLACK", order_qty: 5, fulfilled_qty: 5, pending_qty: 0, unit_price: 190, discount_percent: 0, line_total: 950, deleted_at: null, created_at: "2026-12-23T11:00:02Z" },
];
// The list and the print both read the order's lines from the order row.
Object.assign(order, { sale_order_items: items });

test("short chip shows the short lines; PDF asks pending, billed or full", async ({ page, backend }) => {
  backend.addRows("sale_orders", [order]);
  backend.addRows("sale_order_items", items);
  const shots = process.env.SO_SHORT_SHOTS;

  await page.goto(`/${E2E_ORG_SLUG}/sale-order-dashboard`);
  const chip = page.getByTestId("sale-order-short-chip").filter({ visible: true }).first();
  await expect(chip).toHaveText("3 short", { timeout: 60_000 });
  await chip.click();
  await expect(page.getByTestId("sale-order-short-summary")).toHaveText("2 items · 3 pcs short");
  await expect(page.getByText("NIKE COURT LEGACY CNVS")).toBeVisible();
  await expect(page.getByText("NIKE DUNK LOW RETRO")).toBeVisible();
  await expect(page.getByText("NIKE CROSS TRAINER LOW")).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/1_short_items.png` });

  await page.getByTitle("Download PDF").filter({ visible: true }).first().click();
  const choice = page.getByTestId("sale-order-print-part-dialog");
  await expect(choice).toBeVisible();
  await expect(page.getByTestId("sale-order-print-part-pending")).toContainText("3 pcs");
  await expect(page.getByTestId("sale-order-print-part-billed")).toContainText("11 pcs");
  await expect(page.getByTestId("sale-order-print-part-full")).toContainText("14 pcs");
  if (shots) {
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${shots}/2_pdf_choice.png` });
  }

  await page.getByTestId("sale-order-print-part-pending").click();
  await expect(page.getByRole("heading", { name: "Print Sale Order - Pending Items" })).toBeVisible({ timeout: 30_000 });
  const preview = page.locator(".sale-order-print-container");
  await expect(preview).toContainText("NIKE COURT LEGACY CNVS");
  await expect(preview).toContainText("NIKE DUNK LOW RETRO");
  await expect(preview).not.toContainText("NIKE CROSS TRAINER LOW");
  if (shots) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${shots}/3_pending_pdf_preview.png` });
  }
});
