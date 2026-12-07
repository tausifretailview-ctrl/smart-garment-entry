import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/errorLogger", () => ({ logError: vi.fn(() => Promise.resolve()) }));

import { createLoan, deleteLoan, loanOpeningBalanceNote, type LoanRow, type NewLoanInput } from "./loanService";

/**
 * Review B22 (Dec 2026): a loan taken before EzzyERP had nothing in the books, so its ledger
 * started at zero and the first EMI showed the loan negative on the Balance Sheet. It now gets
 * an opening balance in ledger_opening_balances.
 */
type Call = { table: string; op: string; body?: unknown; filters: Array<[string, string, unknown]> };

function fakeClient(opts: { existingOpening?: boolean; openingError?: { code: string; message: string } } = {}) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, op: "select", filters: [] };
    calls.push(call);
    const result = () => {
      if (table === "ledger_opening_balances" && call.op === "select") {
        return { data: opts.existingOpening ? [{ id: "lob-old" }] : [], error: null };
      }
      if (table === "ledger_opening_balances" && call.op === "insert") {
        return opts.openingError ? { data: null, error: opts.openingError } : { data: { id: "lob-1" }, error: null };
      }
      if (table === "loans" && call.op === "insert") {
        return { data: { id: "loan-1", organization_id: "org-1", ...(call.body as object) }, error: null };
      }
      return { data: null, error: null };
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      insert: (body: unknown) => ((call.op = "insert"), (call.body = body), chain),
      update: (body: unknown) => ((call.op = "update"), (call.body = body), chain),
      delete: () => ((call.op = "delete"), chain),
      eq: (c: string, v: unknown) => (call.filters.push(["eq", c, v]), chain),
      is: (c: string, v: unknown) => (call.filters.push(["is", c, v]), chain),
      like: (c: string, v: unknown) => (call.filters.push(["like", c, v]), chain),
      limit: () => chain,
      single: async () => result(),
      then: (ok: (r: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad),
    };
    return chain;
  };
  return { client: { from }, calls };
}

const input: NewLoanInput = {
  orgId: "org-1",
  lenderName: "SBI",
  loanName: "SBI Term Loan",
  loanAccountId: "old-loan",
  interestAccountId: "int-ledger",
  cashBank: null,
  principal: 120000,
  interestRate: 12,
  interestMethod: "reducing",
  tenureMonths: 12,
  emiAmount: 10662,
  disbursedOn: "2026-12-01",
  firstEmiDate: "2027-01-05",
  processingFee: 0,
  accountNumber: "",
  openingLoan: true,
  notes: "",
};

describe("a loan taken before EzzyERP", () => {
  it("puts the balance owed in the loan ledger as its opening balance", async () => {
    const { client, calls } = fakeClient();
    await createLoan(input, client);
    const opening = calls.find((c) => c.table === "ledger_opening_balances" && c.op === "insert");
    expect(opening?.body).toEqual({
      organization_id: "org-1",
      account_id: "old-loan",
      as_of_date: "2026-12-01",
      debit_amount: 0,
      credit_amount: 120000,
      notes: loanOpeningBalanceNote("loan-1", "SBI Term Loan"),
    });
    expect(calls.some((c) => c.table === "voucher_entries")).toBe(false);
  });

  it("adds none when the ledger already has an opening balance (entered by hand)", async () => {
    const { client, calls } = fakeClient({ existingOpening: true });
    await createLoan(input, client);
    expect(calls.some((c) => c.table === "ledger_opening_balances" && c.op === "insert")).toBe(false);
  });

  it("if the opening balance cannot be saved, the loan is taken back out", async () => {
    const { client, calls } = fakeClient({ openingError: { code: "42501", message: "permission denied" } });
    await expect(createLoan(input, client)).rejects.toMatchObject({ code: "42501" });
    const undo = calls.find((c) => c.table === "loans" && c.op === "update");
    expect(undo?.body).toMatchObject({ deleted_at: expect.any(String) });
    expect(undo?.filters).toContainEqual(["eq", "id", "loan-1"]);
  });

  it("deleting the loan removes only its own opening balance", async () => {
    const { client, calls } = fakeClient();
    const loan = { id: "loan-1", organization_id: "org-1", loan_account_id: "old-loan", opening_loan: true, disbursal_voucher_id: null } as LoanRow;
    await deleteLoan(loan, 0, client);
    const del = calls.find((c) => c.table === "ledger_opening_balances" && c.op === "delete");
    expect(del?.filters).toEqual([
      ["eq", "organization_id", "org-1"],
      ["eq", "account_id", "old-loan"],
      ["like", "notes", "%[loan:loan-1]%"],
    ]);
  });
});

describe("SQL 163", () => {
  const sql = readFileSync("supabase/migrations/20270816120000_loan_opening_balances_backfill.sql", "utf8");
  it("adds the same row the app adds, once, only where the ledger has none", () => {
    expect(sql).toContain("'Loan taken before EzzyERP: ' || l.loan_name || ' [loan:' || l.id || ']'");
    expect(loanOpeningBalanceNote("ID", "NAME")).toBe("Loan taken before EzzyERP: NAME [loan:ID]");
    expect(sql).toMatch(/WHERE l\.opening_loan\s+AND l\.deleted_at IS NULL\s+AND NOT EXISTS/);
    expect(sql).toContain("ON CONFLICT (organization_id, account_id, as_of_date) DO NOTHING;");
    expect(sql).not.toMatch(/^\s*(UPDATE|DELETE)\b/im);
  });
});
