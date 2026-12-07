import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Review B23 (Dec 2026): Sales Analytics read the period's bills in one request, and the server
 * sends at most 1,000 rows, so a busy month showed only its first 1,000 bills (the last days
 * missing). It now reads every bill, page by page, on India days.
 */
const at = (n: number) => new Date(Date.now() - n * 1000).toISOString();
const bills = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    organization_id: E2E_ORG_ID,
    sale_number: `POS/26-27/${i + 1}`,
    sale_type: "pos",
    sale_date: at(i),
    created_at: at(i),
    customer_name: "WALK IN",
    customer_id: null,
    gross_amount: 100,
    discount_amount: 0,
    flat_discount_amount: 0,
    net_amount: 100,
    paid_amount: 100,
    payment_status: "completed",
    payment_method: "cash",
    is_cancelled: false,
    is_dc_bill: false,
    deleted_at: null,
  }));

test("Sales Analytics counts every bill of the period, past 1,000", async ({ page, backend }) => {
  backend.addRows("sales", bills(1500));
  await page.goto(`/${E2E_ORG_SLUG}/sales-analytics`);
  const orders = page.getByText("Total Orders").filter({ visible: true }).first().locator("xpath=..");
  await expect(orders).toContainText("1,500", { timeout: 60_000 });

  const reads = backend.readsOf("sales").map((r) => r.query);
  expect(reads.some((q) => q.includes("offset=1000"))).toBe(true);
  expect(reads.some((q) => /sale_date=lte\.\d{4}-\d{2}-\d{2}T23:59:59\.999\+05:30/.test(q))).toBe(true);
});
