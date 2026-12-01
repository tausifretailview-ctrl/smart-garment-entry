import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_SUPABASE_URL } from "./support/mockBackend";

/**
 * Patel R Choice (Nov 2026): a mix-payment bill was re-tendered (Cash ₹50 + UPI ₹2,020 changed to
 * Cash ₹2,020 + UPI ₹50) after Account Tally was opened. The tally kept the old cash figure until
 * Refresh was pressed, so the day's cash looked ₹1,970 short of the bills.
 */
const sale = (id: string, over: Record<string, unknown>) => ({
  id, organization_id: E2E_ORG_ID, sale_number: `POS/26-27/${id}`, sale_type: "pos", sale_date: new Date().toISOString(),
  customer_id: null, payment_status: "completed", is_cancelled: false, deleted_at: null, sale_return_adjust: 0, refund_amount: 0,
  cash_amount: 0, card_amount: 0, upi_amount: 0, discount_amount: 0, flat_discount_amount: 0, points_redeemed_amount: 0,
  gross_amount: 0, round_off: 0, ...over,
});

test("Account Tally follows a bill whose payment was changed in another tab, without Refresh", async ({ page, backend, baseURL }) => {
  backend.addRows("sales", [
    sale("1", { payment_method: "multiple", net_amount: 4942, paid_amount: 4942, cash_amount: 2042, upi_amount: 2900 }),
    sale("2", { payment_method: "multiple", net_amount: 2070, paid_amount: 2070, cash_amount: 50, upi_amount: 2020 }),
    sale("4", { payment_method: "card", net_amount: 799, paid_amount: 799, card_amount: 799 }),
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/account-tally`);
  const expected = page.getByText(/should be ₹/).filter({ visible: true });
  await expect(expected).toContainText("should be ₹2,092.00", { timeout: 60_000 });

  // Tab 2 (POS in the same browser, with its own Account Tally): the bill's payment is changed
  // the way the app writes it (a sales update), and POS announces the save in that tab.
  const other = await page.context().newPage();
  await backend.install(other, baseURL ?? "http://127.0.0.1");
  await other.goto(`/${E2E_ORG_SLUG}/account-tally`);
  await expect(other.getByText(/should be ₹/).filter({ visible: true })).toContainText("should be ₹2,092.00", { timeout: 60_000 });
  Object.assign(backend.tables.sales.find((s) => s.id === "2")!, { cash_amount: 2020, upi_amount: 50 });
  const status = await other.evaluate(async (url) => {
    const res = await window.fetch(`${url}/rest/v1/sales?id=eq.2`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cash_amount: 2020, upi_amount: 50 }),
    });
    // POS announces its save in its own browser tab (notifyPosSalesChanged).
    if (res.ok) window.dispatchEvent(new CustomEvent("pos-sales-data-changed", { detail: {} }));
    return res.status;
  }, E2E_SUPABASE_URL);
  expect(status).toBe(200);

  // Both tabs show the bills' cash (2,042 + 2,020) within a few seconds, without Refresh.
  await expect(expected).toContainText("should be ₹4,062.00", { timeout: 20_000 });
  await expect(other.getByText(/should be ₹/).filter({ visible: true })).toContainText("should be ₹4,062.00", { timeout: 20_000 });
});

test("a closed day says when its figures changed after the close", async ({ page, backend }) => {
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  backend.addRows("sales", [sale("1", { payment_method: "cash", net_amount: 1500, paid_amount: 1500, cash_amount: 1500 })]);
  // Closed when the cash sale was ₹1,000; a ₹500 cash bill was dated this day afterwards.
  backend.addRows("daily_tally_snapshot", [
    {
      id: "snap-1", organization_id: E2E_ORG_ID, tally_date: today, opening_cash: 0, expected_cash: 1000, physical_cash: 1000,
      difference_amount: 0, leave_in_drawer: 1000, deposit_to_bank: 0, handover_to_owner: 0, notes: null, created_at: new Date().toISOString(),
      denomination_data: { counts: { 500: 2 }, coins: 0, accountTally: { version: 1, closedAt: new Date().toISOString(), closedBy: "manager@e2e.test" } },
    },
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/account-tally`);
  const notice = page.getByTestId("tally-changed-after-close").filter({ visible: true });
  await expect(notice).toBeVisible({ timeout: 60_000 });
  await expect(notice).toContainText("₹1,500.00");
  await expect(notice).toContainText("the close recorded ₹1,000.00");
  await page.screenshot({ path: test.info().outputPath("tally-changed-after-close.png") });
});
