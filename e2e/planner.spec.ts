import { addDays, format } from "date-fns";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Calendar - Planner (Nov 2026): tasks, payment collections and cheque deposits on dates, with
 * staff tagged. Pending work is red on its day and after until it is marked done.
 */
const iso = (d: Date) => format(d, "yyyy-MM-dd");
const today = iso(new Date());
const yesterday = iso(addDays(new Date(), -1));

const row = (over: Record<string, unknown>) => ({
  organization_id: E2E_ORG_ID,
  entry_time: null,
  notes: null,
  customer_id: null,
  supplier_id: null,
  party_name: null,
  amount: null,
  cheque_number: null,
  bank_name: null,
  cheque_status: null,
  priority: "normal",
  status: "pending",
  assigned_employee_ids: [],
  done_at: null,
  deleted_at: null,
  created_at: "2026-11-01T10:00:00Z",
  ...over,
});

test("Planner: overdue work is red until done; a cheque deposit is added with staff tagged", async ({ page, backend }) => {
  backend
    .addRows("employees", [
      { id: "e1", organization_id: E2E_ORG_ID, employee_name: "JAVED BHAI", designation: "Salesman", status: "active", user_id: null, deleted_at: null },
      { id: "e2", organization_id: E2E_ORG_ID, employee_name: "RAJU", designation: "Accounts", status: "active", user_id: null, deleted_at: null },
    ])
    .addRows("customers", [])
    .addRows("planner_entries", [
      row({ id: "p1", entry_date: yesterday, entry_type: "collection", title: "Collect payment – Gupta Footwear", party_name: "Gupta Footwear", amount: 18500, assigned_employee_ids: ["e1"] }),
      row({ id: "p2", entry_date: today, entry_type: "task", title: "Send samples to Mehta", status: "done" }),
    ])
    .keepInserts("planner_entries");

  await page.goto(`/${E2E_ORG_SLUG}/planner`);
  const planner = page.getByTestId("planner-page").filter({ visible: true });
  await expect(planner.getByTestId("planner-month")).toHaveText(format(new Date(), "MMMM yyyy"), { timeout: 60_000 });
  await expect(planner.getByTestId("planner-overdue")).toContainText("1");
  await expect(planner.getByTestId("planner-collections")).toContainText("₹18,500");

  // Yesterday's collection: red on the calendar and in the day list, with the staff name.
  await planner.getByTestId(`planner-day-${yesterday}`).click();
  const card = planner.getByTestId("planner-entry").filter({ hasText: "Gupta Footwear" });
  await expect(card.getByTestId("planner-entry-state")).toHaveText("Overdue");
  await expect(card).toHaveClass(/border-red-300/);
  await expect(card).toContainText("JAVED BHAI");

  await card.getByRole("button", { name: "Mark done Collect payment – Gupta Footwear" }).click();
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("planner_entries")).length)
    .toBe(1);
  expect(backend.calls.find((c) => c.kind === "update" && c.name.startsWith("planner_entries"))!.body).toEqual({ status: "done" });

  // Add a cheque deposit for today, tagged to RAJU.
  await planner.getByTestId(`planner-day-${today}`).click();
  await planner.getByTestId("planner-add").click();
  const dialog = page.getByRole("dialog", { name: "Add to planner" });
  await dialog.getByRole("radio", { name: "Cheque" }).click();
  await dialog.getByLabel("Customer").fill("Ramesh Traders");
  // Shops type in capitals: the title follows the party as typed.
  await expect(dialog.getByLabel("What is to be done")).toHaveValue(/^Deposit cheque – Ramesh Traders$/i);
  await dialog.getByLabel("Amount (₹)").fill("25000");
  await dialog.getByLabel("Cheque no.").fill("004512");
  await dialog.getByLabel("Bank").fill("HDFC");
  await dialog.getByRole("button", { name: "RAJU" }).click();
  await dialog.getByTestId("planner-save").click();

  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name.startsWith("planner_entries")).length)
    .toBe(1);
  expect(backend.calls.find((c) => c.kind === "insert" && c.name.startsWith("planner_entries"))!.body).toMatchObject({
    organization_id: E2E_ORG_ID,
    entry_date: today,
    entry_type: "cheque",
    title: expect.stringMatching(/^Deposit cheque – Ramesh Traders$/i),
    party_name: expect.stringMatching(/^Ramesh Traders$/i),
    amount: 25000,
    cheque_number: "004512",
    bank_name: "HDFC",
    cheque_status: "received",
    status: "pending",
    assigned_employee_ids: ["e2"],
  });
  await expect(dialog).toHaveCount(0);
  // Due today and not deposited yet: red in today's list, with the cheque buttons.
  const cheque = planner.getByTestId("planner-entry").filter({ hasText: "Ramesh Traders" });
  await expect(cheque.getByTestId("planner-entry-state")).toHaveText("Due today");
  await expect(cheque).toContainText("Cheque 004512 · HDFC");
  await expect(cheque.getByRole("button", { name: /^Deposited Deposit cheque – Ramesh Traders$/i })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("planner-desktop.png") });
});

test("Planner is in the menu for every shop", async ({ page, backend }) => {
  backend.addRows("planner_entries", []).addRows("employees", []);
  await page.goto(`/${E2E_ORG_SLUG}/planner`);
  await expect(page.getByTestId("planner-page").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: /Calendar - Planner/ }).filter({ visible: true }).first()).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the month fits the screen with dots for each day's work, and the day list below", async ({ page, backend }) => {
    backend
      .addRows("employees", [])
      .addRows("planner_entries", [
        row({ id: "p1", entry_date: yesterday, entry_type: "collection", title: "Collect payment – Gupta Footwear", amount: 18500 }),
        row({ id: "p2", entry_date: today, entry_type: "task", title: "Send samples to Mehta" }),
      ]);
    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    const planner = page.getByTestId("planner-page").filter({ visible: true });
    await expect(planner.getByTestId("planner-grid")).toBeVisible({ timeout: 60_000 });
    await expect(planner.getByTestId("planner-entry")).toHaveCount(1);
    await expect(planner.getByTestId("planner-entry")).toContainText("Send samples to Mehta");
    const box = await planner.getByTestId("planner-grid").boundingBox();
    expect(box!.width).toBeLessThanOrEqual(390);
    await page.waitForTimeout(800);
    await page.screenshot({ path: test.info().outputPath("planner-phone.png"), fullPage: true });
  });
});

test.describe("Phase 2", () => {
  const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", opening_balance: 0, deleted_at: null };
  const invoice = {
    id: "sale-1", organization_id: E2E_ORG_ID, sale_number: "INV/26-27/1", sale_date: "2026-11-10", sale_type: "invoice",
    net_amount: 999, paid_amount: 0, sale_return_adjust: 0, payment_status: "pending", payment_method: "pay_later",
    cash_amount: 0, card_amount: 0, upi_amount: 0, customer_id: "cust-1", customer_name: "RAVI KUMAR",
    customer_phone: "9876543210", customer_address: null, is_cancelled: false, deleted_at: null, due_date: today,
  };

  test("a bill due today is red; Receive payment on a collection opens the receipt filled in and marks it done", async ({ page, backend }) => {
    backend
      .addRows("employees", [])
      .addRows("customers", [customer])
      .addRows("sales", [invoice])
      .addRows("planner_entries", [
        row({ id: "c1", entry_date: today, entry_type: "collection", title: "Collect payment – RAVI KUMAR", customer_id: "cust-1", party_name: "RAVI KUMAR", amount: 999 }),
      ]);
    backend.onRpc("get_customer_party_balances_all", () => [
      { customer_id: "cust-1", customer_name: "RAVI KUMAR", signed_balance: 999, advance_available: 0, direction: "Dr", net_position: 999, total_dr: 999, total_cr: 0, net_receivable: 999 },
    ]);
    backend.onRpc("get_customer_financial_snapshot_batch", () => [
      { customer_id: "cust-1", outstanding_dr: 999, advance_available: 0, cn_available_total: 0, cn_pending_count: 0, gross_outstanding_dr: 999, net_position: 999 },
    ]);
    backend.onRpc("generate_voucher_number", () => "RCP/26-27/1");

    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    const planner = page.getByTestId("planner-page").filter({ visible: true });
    await expect(planner.getByTestId("planner-day")).toContainText(/entr/, { timeout: 60_000 });

    // The unpaid bill sits on its due date, red, from the sale bill (not a planner entry).
    const bill = planner.getByTestId("planner-auto");
    await expect(bill).toContainText("Bill INV/26-27/1 · RAVI KUMAR");
    await expect(bill.getByTestId("planner-auto-state")).toHaveText("Due today");
    await expect(bill).toContainText("₹999");
    await page.screenshot({ path: test.info().outputPath("planner-bill-due.png") });

    // Receive payment on the planned collection: Customer Receipt opens with RAVI KUMAR and ₹999.
    await planner.getByRole("button", { name: "Receive payment Collect payment – RAVI KUMAR" }).click();
    const payments = page.getByRole("dialog").filter({ hasText: "Quick Payments" });
    await expect(payments).toBeVisible();
    await expect(payments).toContainText("RAVI KUMAR");
    await expect(payments.getByPlaceholder("₹ Amount").first()).toHaveValue("999");
    await payments.getByText("INV/26-27/1").click();
    await payments.getByRole("button", { name: /Record Payment/ }).first().click();

    await expect(page.getByRole("dialog", { name: "Payment Receipt" })).toBeVisible();
    expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "voucher_entries")[0].body).toMatchObject({
      reference_id: "sale-1",
      total_amount: 999,
      payment_method: "cash",
    });
    // Paid: the collection is marked done.
    await expect
      .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("planner_entries")).map((c) => c.body))
      .toContainEqual({ status: "done" });
  });

  test("Cheque register: to deposit (red when due), totals, and Deposited moves it on", async ({ page, backend }) => {
    const nextWeek = iso(addDays(new Date(), 7));
    backend.addRows("employees", [{ id: "e2", organization_id: E2E_ORG_ID, employee_name: "RAJU", designation: null, status: "active", user_id: null, deleted_at: null }]);
    backend.addRows("planner_entries", [
      row({ id: "q1", entry_date: yesterday, entry_type: "cheque", title: "Deposit cheque – Gupta", party_name: "Gupta Footwear", amount: 18500, cheque_number: "004512", bank_name: "HDFC", cheque_status: "received", assigned_employee_ids: ["e2"] }),
      row({ id: "q2", entry_date: nextWeek, entry_type: "cheque", title: "Deposit cheque – Mehta", party_name: "Mehta Shoes", amount: 6500, cheque_number: "778899", bank_name: "SBI", cheque_status: "received" }),
      row({ id: "q3", entry_date: yesterday, entry_type: "cheque", title: "Deposit cheque – Shah", party_name: "Shah Traders", amount: 4000, cheque_number: "112233", bank_name: "ICICI", cheque_status: "bounced" }),
    ]);

    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    const planner = page.getByTestId("planner-page").filter({ visible: true });
    await planner.getByRole("tab", { name: "Cheque register" }).click({ timeout: 60_000 });
    const register = planner.getByTestId("cheque-register");
    await expect(register.getByTestId("cheque-view-to_deposit")).toContainText("2 · ₹25,000");
    await expect(register.getByTestId("cheque-view-bounced")).toContainText("1 · ₹4,000");

    const rows = register.getByTestId("cheque-row");
    await expect(rows).toHaveCount(2);
    // Oldest first; yesterday's cheque not yet deposited is red.
    await expect(rows.nth(0)).toContainText("Gupta Footwear");
    await expect(rows.nth(0)).toContainText("RAJU");
    await expect(rows.nth(0)).toHaveClass(/bg-red-50/);
    await expect(rows.nth(1)).not.toHaveClass(/bg-red-50/);
    await expect(register.getByTestId("cheque-total")).toHaveText("₹25,000");
    await page.screenshot({ path: test.info().outputPath("planner-cheque-register.png") });

    await register.getByRole("button", { name: "Deposited cheque 004512" }).click();
    await expect
      .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("planner_entries")).length)
      .toBe(1);
    expect(backend.calls.find((c) => c.kind === "update" && c.name.startsWith("planner_entries"))!.body).toEqual({
      cheque_status: "deposited",
      status: "pending",
    });
  });
});
