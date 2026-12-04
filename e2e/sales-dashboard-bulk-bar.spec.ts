import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill dashboard on a PC (Dec 2026): after ticking several bills the bar with Print (print
 * them all at once), Send Reminder, Export and Mark Paid did not show. It sat at the bottom of the
 * scrolling bill list, so with a page of bills it was out of sight; it now stays at the bottom of
 * the screen.
 */
const sale = (n: number) => ({
  id: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`,
  organization_id: E2E_ORG_ID, sale_number: `INV/26-27/${n}`, sale_type: "invoice",
  sale_date: new Date(Date.now() - n * 60_000).toISOString(), created_at: new Date(Date.now() - n * 60_000).toISOString(),
  customer_id: null, customer_name: `CUSTOMER ${n}`, customer_phone: "9822000000", gross_amount: 1000, discount_amount: 0,
  flat_discount_amount: 0, net_amount: 1000, paid_amount: 0, payment_method: "pay_later", payment_status: "pending",
  delivery_status: "undelivered", salesman: null, total_qty: 1, sale_return_adjust: 0, credit_applied: 0,
  is_cancelled: false, shop_name: null, deleted_at: null,
});

test.use({ viewport: { width: 1366, height: 768 } });

test("ticking bills further down the list shows the Print bar on screen", async ({ page, backend }) => {
  backend.addRows("sales", Array.from({ length: 60 }, (_, i) => sale(i + 1)));
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  await expect(page.getByText("INV/26-27/1", { exact: true }).first()).toBeVisible({ timeout: 60_000 });

  const row = (n: number) => page.getByRole("row", { name: new RegExp(`INV/26-27/${n}\\b`) });
  await row(45).scrollIntoViewIfNeeded();
  await row(45).getByRole("checkbox").click();
  await row(46).getByRole("checkbox").click();

  const bar = page.getByRole("region", { name: "Bulk invoice actions" });
  await expect(bar).toContainText("2 selected");
  await expect(bar.getByRole("button", { name: "Print" })).toBeInViewport();

  // Still on screen after scrolling the list back to the top.
  await page.getByText("INV/26-27/1", { exact: true }).first().scrollIntoViewIfNeeded();
  await expect(bar.getByRole("button", { name: "Print" })).toBeInViewport();
});
