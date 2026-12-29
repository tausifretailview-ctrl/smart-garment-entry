import { test, expect } from "./support/test";
import type { Page } from "@playwright/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * PDC cheques (SQL 237, Dec 2026): a post-dated cheque waits on Accounts → PDC Cheques without
 * touching the balance; Clear opens Record Payments filled from the cheque (bills oldest first,
 * receipt dated the cheque date) and saving marks the cheque cleared. Field Sales shows the
 * customer's cheques and adds one.
 */
const NOW = new Date("2026-12-29T12:00:00+05:30");
const base = { organization_id: E2E_ORG_ID, is_cancelled: false, deleted_at: null };
const customer = { ...base, id: "cust-1", customer_name: "AAMAN TRADERS", phone: "9876543210", address: "MG Road", email: null, opening_balance: 0, status: "active" };
const sale = (no: string, date: string, net: number) => ({
  ...base, id: `sale-${no}`, sale_number: `INV/26-27/${no}`, sale_date: date, sale_type: "invoice",
  net_amount: net, gross_amount: net, paid_amount: 0, sale_return_adjust: 0, payment_status: "pending",
  payment_method: "pay_later", cash_amount: 0, card_amount: 0, upi_amount: 0, discount_amount: 0, flat_discount_amount: 0,
  customer_id: "cust-1", customer_name: "AAMAN TRADERS", customer_phone: "9876543210", customer_address: null,
  created_at: `${date}T10:00:00+05:30`,
});
const pdc = (id: string, no: string, date: string, amount: number, over: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, customer_id: "cust-1", cheque_number: no, cheque_date: date, amount,
  bank_name: "HDFC BANK", received_date: "2026-12-10", status: "pending", notes: null, source: "office",
  received_by_name: null, created_at: "2026-12-10T10:00:00Z", deposited_at: null, cleared_at: null,
  cleared_voucher_number: null, bounced_at: null, bounce_reason: null,
  customers: { customer_name: "AAMAN TRADERS", phone: "9876543210" },
  ...over,
});

if (process.env.SHOT_DIR) test.use({ deviceScaleFactor: 2 });
async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
}

test("PDC Cheques page: due today / date passed, calendar, Clear posts the receipt and marks it cleared", async ({ page, backend }) => {
  await page.clock.setFixedTime(NOW);
  backend
    .addRows("customers", [customer])
    .addRows("sales", [sale("41", "2026-11-02", 12000), sale("48", "2026-11-20", 9000)])
    .addRows("voucher_entries", [])
    .addRows("pdc_cheques", [
      pdc("p1", "004512", "2026-12-27", 15000),
      pdc("p2", "004513", "2026-12-29", 6000, { source: "field_app", received_by_name: "JAVED BHAI" }),
      pdc("p3", "004514", "2027-01-15", 20000),
      pdc("p4", "004401", "2026-12-01", 5000, { status: "cleared", cleared_voucher_number: "RCP/26-27/90" }),
    ]);
  backend.onRpc("get_customer_party_balances_all", () => [
    { customer_id: "cust-1", customer_name: "AAMAN TRADERS", signed_balance: 21000, advance_available: 0, direction: "Dr", net_position: 21000, total_dr: 21000, total_cr: 0, net_receivable: 21000 },
  ]);
  backend.onRpc("get_customer_financial_snapshot_batch", () => [
    { customer_id: "cust-1", outstanding_dr: 21000, advance_available: 0, cn_available_total: 0, cn_pending_count: 0, gross_outstanding_dr: 21000, net_position: 21000 },
  ]);
  backend.onRpc("generate_voucher_number", () => "RCP/26-27/120");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/pdc-cheques`);
  const pageEl = page.getByTestId("pdc-cheques-page");
  await expect(pageEl.getByTestId("pdc-table").locator("tbody tr")).toHaveCount(3, { timeout: 60_000 });
  await expect(page.getByTestId("pdc-kpi-overdue")).toContainText("₹15,000");
  await expect(page.getByTestId("pdc-kpi-today")).toContainText("₹6,000");
  await expect(page.getByTestId("pdc-kpi-open")).toContainText("₹41,000");
  await expect(pageEl.getByText(/Field app · JAVED BHAI/)).toBeVisible();
  await shot(page, "pdc_page_1440");

  await page.getByRole("button", { name: "Cleared", exact: true }).click();
  await expect(pageEl.getByTestId("pdc-table").locator("tbody tr")).toHaveCount(1);
  await expect(pageEl.getByText("RCP/26-27/90")).toBeVisible();
  await page.getByRole("button", { name: "All pending" }).first().click();

  // Clear the cheque whose date has passed: Record Payments opens filled from it.
  await pageEl.getByTestId("pdc-table").locator("tbody tr").first().getByTestId("pdc-clear").click();
  await expect(page).toHaveURL(/accounts-payments\?tab=customer-payment&pdc=p1/);
  await expect(page.getByTestId("pdc-clear-banner")).toContainText("Clearing PDC cheque 004512", { timeout: 60_000 });
  await expect(page.getByPlaceholder("Enter amount")).toHaveValue("15000.00");
  await expect(page.getByPlaceholder("Enter cheque number")).toHaveValue("004512");
  await expect(page.getByTestId("cp-grid-pay-total")).toHaveText("₹15,000");
  await shot(page, "pdc_clear_payment_1440");

  await page.keyboard.press("Control+s");
  await expect
    .poll(() =>
      backend.calls
        .filter((c) => c.kind === "insert" && c.name === "voucher_entries")
        .flatMap((c) => (Array.isArray(c.body) ? c.body : [c.body]) as Array<Record<string, unknown>>)
        .map((v) => [v.reference_id, v.total_amount, v.payment_method, v.voucher_date]),
    )
    .toEqual([
      ["sale-41", 12000, "cheque", "2026-12-27"],
      ["sale-48", 3000, "cheque", "2026-12-27"],
    ]);
  await expect
    .poll(() =>
      backend.calls
        .filter((c) => c.kind === "update" && c.name === "pdc_cheques")
        .map((c) => (c.body as Record<string, unknown>).status),
    )
    .toEqual(["cleared"]);
  await expect(page.getByTestId("pdc-clear-banner")).toHaveCount(0);
});

test("Field Sales: customer account PDC tab lists cheques and adds one from the app", async ({ page, backend }) => {
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({ width: 360, height: 760 });
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer])
    .addRows("sales", [sale("41", "2026-11-02", 12000)])
    .addRows("sale_orders", [])
    .addRows("voucher_entries", [])
    .addRows("sale_returns", [])
    .addRows("pdc_cheques", [pdc("p1", "004512", "2027-01-05", 15000)]);

  await page.goto(`/${E2E_ORG_SLUG}/salesman/customer/cust-1`);
  const account = page.getByTestId("fs-customer-account");
  await expect(account.getByText("AAMAN TRADERS").first()).toBeVisible({ timeout: 60_000 });
  await account.getByTestId("fs-pdc-tab").click();
  const tab = page.getByTestId("fs-pdc");
  await expect(tab).toContainText("Cheque 004512");
  await expect(tab).toContainText("₹15,000");
  await expect(tab).toContainText("In 7 days");

  await tab.getByTestId("fs-pdc-add").click();
  const form = page.getByTestId("pdc-form");
  await form.getByLabel("Cheque No.").fill("778899");
  await form.getByLabel("Cheque Date").fill("20/01/2027");
  await form.getByLabel("Amount (₹)").fill("8000");
  await form.getByLabel("Bank").fill("SBI");
  await shot(page, "pdc_field_add_360");
  await form.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(() =>
      backend.calls
        .filter((c) => c.kind === "insert" && c.name === "pdc_cheques")
        .flatMap((c) => (Array.isArray(c.body) ? c.body : [c.body]) as Array<Record<string, unknown>>)
        .map((r) => [r.customer_id, r.cheque_number, r.cheque_date, r.amount, r.source, r.received_by_name]),
    )
    .toEqual([["cust-1", "778899", "2027-01-20", 8000, "field_app", "JAVED BHAI"]]);
  await shot(page, "pdc_field_tab_360");
});
