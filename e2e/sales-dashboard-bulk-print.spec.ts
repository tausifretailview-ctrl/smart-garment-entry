import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill dashboard (Dec 2026): ticking several bills and pressing Print took long. Each bill
 * fetched its lines, their products, its customer and its finance details one after another,
 * bill after bill. All ticked bills are now loaded together in a few batched reads.
 */
const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const customer = (n: number) => ({
  id: `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`, organization_id: E2E_ORG_ID,
  customer_name: `CUSTOMER ${n}`, phone: `98220000${String(n).padStart(2, "0")}`, gst_number: n === 1 ? "27ABCDE1234F1Z5" : null,
  transport_details: null, points_balance: 0, address: `SHOP ${n}, MAIN ROAD`, deleted_at: null, status: "active",
});
const sale = (n: number) => ({
  id: id(n), organization_id: E2E_ORG_ID, sale_number: `INV/26-27/${n}`, sale_type: "invoice",
  sale_date: new Date(Date.now() - n * 60_000).toISOString(), created_at: new Date(Date.now() - n * 60_000).toISOString(),
  customer_id: customer(n).id, customer_name: `CUSTOMER ${n}`, customer_phone: customer(n).phone, customer_address: `SHOP ${n}, MAIN ROAD`,
  gross_amount: 1000 * n, discount_amount: 0, flat_discount_amount: 0, net_amount: 1000 * n, paid_amount: 0,
  payment_method: "pay_later", payment_status: "pending", delivery_status: "undelivered", salesman: null, total_qty: n,
  sale_return_adjust: 0, credit_applied: 0, is_cancelled: false, shop_name: null, deleted_at: null,
});
const item = (n: number) => ({
  id: `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`, sale_id: id(n), organization_id: E2E_ORG_ID,
  product_id: "p-1", product_name: `SHIRT FOR BILL ${n}`, size: "M", barcode: `10000${n}`, hsn_code: "6205", mrp: 1000,
  quantity: n, unit_price: 1000, line_total: 1000 * n, gst_percent: 5, discount_percent: 0, color: "BLUE",
  created_at: new Date().toISOString(), deleted_at: null,
});

test.use({ viewport: { width: 1366, height: 768 } });

test("Print of 5 ticked bills: one batched read of lines, customers and finance details, all 5 printed", async ({ page, backend }) => {
  const N = 5;
  backend
    .addRows("customers", Array.from({ length: N }, (_, i) => customer(i + 1)))
    .addRows("sales", Array.from({ length: N }, (_, i) => sale(i + 1)))
    .addRows("sale_items", Array.from({ length: N }, (_, i) => item(i + 1)))
    .addRows("products", [{ id: "p-1", organization_id: E2E_ORG_ID, product_name: "SHIRT", brand: "BLUE OLIVES", color: "BLUE", style: "SLIM", deleted_at: null }])
    .addRows("sale_financer_details", [])
    .honourInFilters("sale_items", "customers");
  await page.addInitScript(() => {
    // No real print dialog in the test browser.
    window.print = () => {};
    const frame = HTMLIFrameElement.prototype as unknown as { __printPatched?: boolean };
    if (!frame.__printPatched) {
      frame.__printPatched = true;
      const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow")!;
      Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
        get() {
          const w = desc.get!.call(this) as Window | null;
          if (w) w.print = () => {};
          return w;
        },
      });
    }
  });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  await expect(page.getByText("INV/26-27/1", { exact: true }).first()).toBeVisible({ timeout: 60_000 });

  for (let n = 1; n <= N; n++) {
    await page.getByRole("row", { name: new RegExp(`INV/26-27/${n}\\b`) }).getByRole("checkbox").click();
  }
  const bar = page.getByRole("region", { name: "Bulk invoice actions" });
  await expect(bar).toContainText(`${N} selected`);
  const readsBefore = backend.reads.length;
  await bar.getByRole("button", { name: "Print" }).click();
  await expect(page.getByText(/^5 (in one print job|printed)/).first()).toBeVisible({ timeout: 30_000 });

  const reads = backend.reads.slice(readsBefore);
  const count = (table: string) => reads.filter((r) => r.table === table).length;
  expect(count("sale_items")).toBe(1);
  expect(count("sale_financer_details")).toBe(1);
  expect(count("customers")).toBeLessThanOrEqual(2); // the batched read (+ an address lookup at most)
  expect(count("products")).toBeLessThanOrEqual(1);

  // Each bill was drawn with its own lines.
  const job = page.locator(".bulk-invoice-print-root .bulk-invoice-print-page");
  await expect(job).toHaveCount(N);
  for (let n = 1; n <= N; n++) await expect(job.nth(n - 1)).toContainText(`SHIRT FOR BILL ${n}`);
});
