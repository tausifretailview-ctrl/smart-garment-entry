import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_SUPABASE_URL } from "./support/mockBackend";

/**
 * Patel R Choice (Nov 2026): the POS Dashboard sometimes did not show a bill until Refresh: a new
 * bill saved in POS, or a bill whose payment was changed (same bill, new amounts).
 */
const sale = (id: string, over: Record<string, unknown>) => ({
  id, organization_id: E2E_ORG_ID, sale_number: `POS/26-27/${id}`, sale_type: "pos", sale_date: new Date().toISOString(),
  created_at: new Date().toISOString(), customer_id: null, customer_name: "Walk-in Customer", payment_status: "completed",
  is_cancelled: false, deleted_at: null, sale_return_adjust: 0, refund_amount: 0, cash_amount: 0, card_amount: 0, upi_amount: 0,
  discount_amount: 0, flat_discount_amount: 0, points_redeemed_amount: 0, gross_amount: 0, round_off: 0, total_qty: 1, ...over,
});

test("POS Dashboard shows a new bill and a re-tendered bill from another tab without Refresh", async ({ page, backend, baseURL }) => {
  backend.addRows("sales", [sale("1", { payment_method: "multiple", net_amount: 2070, paid_amount: 2070, cash_amount: 50, upi_amount: 2020 })]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-dashboard`);
  const row = (n: string) => page.locator("tr", { hasText: `POS/26-27/${n}` }).filter({ visible: true }).first();
  await expect(row("1")).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: test.info().outputPath("before.png") });

  const other = await page.context().newPage();
  await backend.install(other, baseURL ?? "http://127.0.0.1");
  await other.goto(`/${E2E_ORG_SLUG}/pos-dashboard`);
  await expect(other.locator("tr", { hasText: "POS/26-27/1" }).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });

  // A new bill, and the first bill re-tendered (Cash ₹2,020 + UPI ₹50), saved in the other tab.
  backend.addRows("sales", [sale("2", { payment_method: "upi", net_amount: 999, paid_amount: 999, upi_amount: 999 })]);
  Object.assign(backend.tables.sales[0], { cash_amount: 2020, upi_amount: 50 });
  await other.evaluate(async (url) => {
    await window.fetch(`${url}/rest/v1/sales?id=eq.1`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cash_amount: 2020, upi_amount: 50 }),
    });
  }, E2E_SUPABASE_URL);

  await expect(row("2")).toBeVisible({ timeout: 15_000 });
  // The re-tendered bill shows its new cash, not the old ₹50.
  await expect(row("1")).toContainText("₹2,020", { timeout: 15_000 });
  await page.screenshot({ path: test.info().outputPath("after.png") });
});

test("POS Dashboard shows a bill re-tendered in another tab (same bill, new amounts) without Refresh", async ({ page, backend, baseURL }) => {
  backend.addRows("sales", [sale("1", { payment_method: "multiple", net_amount: 2070, paid_amount: 2070, cash_amount: 50, upi_amount: 2020 })]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-dashboard`);
  const row = page.locator("tr", { hasText: "POS/26-27/1" }).filter({ visible: true }).first();
  await expect(row).toContainText("₹2,020", { timeout: 60_000 }); // UPI
  await expect(row).toContainText("₹50");

  const other = await page.context().newPage();
  await backend.install(other, baseURL ?? "http://127.0.0.1");
  await other.goto(`/${E2E_ORG_SLUG}/pos-dashboard`);
  await expect(other.locator("tr", { hasText: "POS/26-27/1" }).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  // A shop connection: the dashboard's bill list takes a few seconds to come back.
  await page.route(/\/rest\/v1\/sales\?select=/, async (route) => {
    await new Promise((r) => setTimeout(r, 4000));
    await route.fallback();
  });
  Object.assign(backend.tables.sales[0], { cash_amount: 2020, upi_amount: 50, updated_at: new Date().toISOString() });
  await other.evaluate(async (url) => {
    await window.fetch(`${url}/rest/v1/sales?id=eq.1`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cash_amount: 2020, upi_amount: 50 }),
    });
  }, E2E_SUPABASE_URL);

  // Cash column now ₹2,020 and UPI ₹50 (cells in order: amount, cash, card, upi).
  await expect.poll(async () => (await row.locator("td").allTextContents()).join("|"), { timeout: 25_000 }).toMatch(/₹2,070\|₹2,020\|-\|₹50\|/);
});
