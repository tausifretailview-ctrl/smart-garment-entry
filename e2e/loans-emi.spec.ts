import { readFileSync } from "node:fs";
import { addMonths, format } from "date-fns";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Accounts → Loans & EMI (user request): a business loan received in the bank, its EMI
 * schedule, and an EMI paid with the principal / interest split posted to the ledgers.
 */
const seedSource = readFileSync("src/utils/accounting/seedDefaultAccounts.ts", "utf8");
const systemAccounts = [...seedSource.matchAll(
  /account_code: "(\d+)",\s*account_name: "([^"]+)",\s*account_type: "(\w+)",\s*account_group: "([^"]+)"/g,
)].map((m) => ({
  id: `acc-${m[1]}`, organization_id: E2E_ORG_ID, account_code: m[1], account_name: m[2],
  account_type: m[3], account_group: m[4], parent_account_id: null, is_system_account: true,
}));

const inserts = (backend: { calls: Array<{ kind: string; name: string; body: unknown }> }, table: string) =>
  backend.calls.filter((c) => c.kind === "insert" && c.name === table).map((c) => c.body as Record<string, unknown> | Array<Record<string, unknown>>);
const lineTriples = (lines: unknown) =>
  (lines as Array<Record<string, unknown>>).map((l) => [l.account_id, l.debit_amount, l.credit_amount]);

test("Loans & EMI: add a loan, pay an EMI with principal + interest, undo it", async ({ page, backend }) => {
  backend.addRows("chart_of_accounts", systemAccounts).keepInserts("chart_of_accounts", "loans", "loan_payments", "voucher_entries");
  let number = 0;
  backend.onRpc("generate_voucher_number", (body) => `${body.p_type === "receipt" ? "RCP" : "PAY"}/26-27/${++number + 40}`);

  await page.goto(`/${E2E_ORG_SLUG}/loans-emi`);
  const screen = page.getByTestId("loans-emi");
  await expect(screen.getByRole("heading", { name: "Loans & EMI" })).toBeVisible({ timeout: 60_000 });
  await expect(screen.getByTestId("loans-list")).toContainText("No loans yet");

  // New loan: ₹5,00,000 at 10.5% for 36 months → EMI ₹16,251 (bank formula), ₹5,000 fee deducted.
  await screen.getByTestId("loan-new").click();
  const dlg = page.getByTestId("loan-new-dialog");
  await dlg.getByTestId("loan-lender").fill("HDFC Bank");
  await dlg.getByTestId("loan-name").fill("HDFC Business Loan");
  await dlg.getByTestId("loan-amount").fill("500000");
  await dlg.getByTestId("loan-rate").fill("10.5");
  await dlg.getByTestId("loan-months").fill("36");
  await expect(dlg.getByTestId("loan-emi")).toHaveValue("16251");
  await expect(dlg.getByTestId("loan-new-totals")).toContainText("85,045");
  await dlg.getByLabel("Processing fee deducted (₹)").fill("5000");
  await expect(dlg.getByTestId("loan-journal-preview")).toContainText("Bank Account");
  await dlg.getByTestId("loan-save").click();
  await expect.poll(() => inserts(backend, "loans").length).toBe(1);

  // Ledgers: "Interest on Loan" (expense) and the loan ledger under Loans (Liability).
  const coa = inserts(backend, "chart_of_accounts") as Array<Record<string, unknown>>;
  expect(coa[0]).toMatchObject({ account_name: "Interest on Loan", account_type: "Expense", account_group: "Indirect Expenses" });
  expect(coa[1]).toMatchObject({ account_type: "Liability", account_group: "Loans (Liability)" });
  expect(String(coa[1].account_name).toUpperCase()).toBe("HDFC BUSINESS LOAN");
  const interestId = backend.tables.chart_of_accounts.find((r) => r.account_name === "Interest on Loan")!.id;
  const loanLedgerId = backend.tables.chart_of_accounts.find((r) => r.account_group === "Loans (Liability)")!.id;

  // Loan received: voucher (bank receipt of the net amount) + Dr Bank, Dr Interest (fee) / Cr Loan.
  expect(inserts(backend, "voucher_entries")[0]).toMatchObject({
    voucher_type: "receipt",
    reference_type: "third_party",
    reference_id: loanLedgerId,
    payment_method: "bank_transfer",
    total_amount: 495000,
  });
  expect(lineTriples(inserts(backend, "journal_lines")[0])).toEqual([
    ["acc-1010", 495000, 0],
    [interestId, 5000, 0],
    [loanLedgerId, 0, 500000],
  ]);
  expect(inserts(backend, "loans")[0]).toMatchObject({ principal: 500000, interest_rate: 10.5, tenure_months: 36, emi_amount: 16251, opening_loan: false });

  // Schedule: 36 EMIs, the first one due next month.
  const detail = screen.getByTestId("loan-detail");
  await expect(detail.getByTestId("loan-schedule-row")).toHaveCount(36);
  await expect(detail.getByTestId("loan-schedule-row").first()).toHaveAttribute("data-status", "next");
  await expect(detail.getByTestId("loan-outstanding")).toContainText("5,00,000");
  await expect(screen.getByTestId("loans-next-emi")).toContainText("16,251");

  // Pay EMI 1: interest ₹4,375, principal ₹11,876.
  await detail.getByTestId("loan-pay-emi").click();
  const pay = page.getByTestId("loan-pay-dialog");
  await expect(pay.getByTestId("loan-pay-amount")).toHaveValue("16251");
  await expect(pay.getByTestId("loan-pay-interest")).toHaveValue("4375");
  await expect(pay.getByTestId("loan-journal-preview")).toContainText("11,876");
  await pay.getByTestId("loan-pay-save").click();
  await expect.poll(() => inserts(backend, "loan_payments").length).toBe(1);

  const emiVoucher = inserts(backend, "voucher_entries")[1] as Record<string, unknown>;
  expect(emiVoucher).toMatchObject({ voucher_type: "payment", reference_id: loanLedgerId, total_amount: 16251 });
  expect(String(emiVoucher.description)).toMatch(/^Loan EMI 1\/36: /);
  expect(lineTriples(inserts(backend, "journal_lines")[1])).toEqual([
    [loanLedgerId, 11876, 0],
    [interestId, 4375, 0],
    ["acc-1010", 0, 16251],
  ]);
  expect(inserts(backend, "loan_payments")[0]).toMatchObject({
    kind: "emi", installment_no: 1, amount: 16251, principal_amount: 11876, interest_amount: 4375, cash_bank_account_id: "acc-1010",
  });

  await expect(detail.getByTestId("loan-outstanding")).toContainText("4,88,124");
  await expect(detail.getByTestId("loan-schedule-row").first()).toHaveAttribute("data-status", "paid");
  await expect(screen.getByTestId("loans-interest-paid")).toContainText("4,375");

  // Undo: the journal goes, the voucher and the payment row are marked deleted.
  await detail.getByTestId("loan-payments").getByRole("button", { name: /Undo/ }).click();
  await page.getByRole("button", { name: "Undo payment" }).click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "delete" && c.name === "journal_entries").length).toBe(1);
  await expect(detail.getByTestId("loan-schedule-row").first()).toHaveAttribute("data-status", "next");
  await expect(detail.getByTestId("loan-outstanding")).toContainText("5,00,000");
});

test("Loans & EMI: a loan taken before EzzyERP makes no 'loan received' entry", async ({ page, backend }) => {
  const nextEmi = format(addMonths(new Date(), 1), "05/MM/yyyy"); // date boxes take dd/mm/yyyy
  backend.addRows("chart_of_accounts", [
    ...systemAccounts,
    { id: "old-loan", organization_id: E2E_ORG_ID, account_code: "9001", account_name: "SBI Term Loan", account_type: "Liability", account_group: "Loans (Liability)", parent_account_id: null, is_system_account: false },
    { id: "int-ledger", organization_id: E2E_ORG_ID, account_code: "9002", account_name: "Interest on Loan", account_type: "Expense", account_group: "Indirect Expenses", parent_account_id: null, is_system_account: false },
  ]).keepInserts("loans");

  await page.goto(`/${E2E_ORG_SLUG}/loans-emi`);
  const screen = page.getByTestId("loans-emi");
  await expect(screen.getByRole("heading", { name: "Loans & EMI" })).toBeVisible({ timeout: 60_000 });
  await screen.getByTestId("loan-new").click();
  const dlg = page.getByTestId("loan-new-dialog");
  await dlg.getByTestId("loan-opening").click();
  await dlg.getByTestId("loan-lender").fill("SBI");
  await dlg.getByTestId("loan-name").fill("SBI Term Loan");
  await dlg.getByTestId("loan-amount").fill("120000");
  await dlg.getByTestId("loan-rate").fill("12");
  await dlg.getByTestId("loan-months").fill("12");
  await dlg.getByTestId("loan-first-emi").fill(nextEmi);
  await dlg.getByRole("combobox").filter({ hasText: /New ledger/ }).click();
  await page.getByRole("option", { name: "SBI Term Loan", exact: true }).click();
  await expect(dlg.getByTestId("loan-journal-preview")).toHaveCount(0);
  await dlg.getByTestId("loan-save").click();
  await expect.poll(() => inserts(backend, "loans").length).toBe(1);

  expect(inserts(backend, "loans")[0]).toMatchObject({
    loan_account_id: "old-loan", interest_account_id: "int-ledger", opening_loan: true, cash_bank_account_id: null, disbursal_voucher_id: null, emi_amount: 10662,
  });
  expect(inserts(backend, "voucher_entries")).toHaveLength(0);
  expect(inserts(backend, "journal_lines")).toHaveLength(0);
  expect(inserts(backend, "chart_of_accounts")).toHaveLength(0);
  // Review B22: the balance owed goes in the loan ledger as its opening balance, so the
  // Balance Sheet shows the loan and the first EMI does not push the ledger negative.
  await expect.poll(() => inserts(backend, "ledger_opening_balances").length).toBe(1);
  const opening = inserts(backend, "ledger_opening_balances")[0] as Record<string, unknown>;
  expect(opening).toMatchObject({ organization_id: E2E_ORG_ID, account_id: "old-loan", debit_amount: 0, credit_amount: 120000 });
  expect(String(opening.notes)).toMatch(/^Loan taken before EzzyERP: SBI Term Loan \[loan:.+\]$/i);
  await expect(screen.getByTestId("loan-detail").getByTestId("loan-schedule-row")).toHaveCount(12);
  expect(inserts(backend, "loans")[0]).toMatchObject({ first_emi_date: format(addMonths(new Date(), 1), "yyyy-MM-05") });
});
