/**
 * Accounts → Loans & EMI: database side (see loans.ts for the maths and the posting lines).
 *
 * Each money step is a voucher (so the bank / cash ledger, Day Book and cash tally show it)
 * plus a journal with the principal / interest split. A failed step undoes what it wrote.
 */
import { supabase } from "@/integrations/supabase/client";
import { rollbackStep } from "@/lib/rollbackStep";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";
import { clearSeedDefaultAccountsCache, type SeededAccount } from "@/utils/accounting/seedDefaultAccounts";
import { deleteJournalEntryByReference, postJournalEntry } from "@/utils/accounting/journalService";
import { allocateThirdPartyAccountCode, isUniqueAccountCodeViolation } from "@/utils/accounting/thirdPartyAccounts";
import {
  paymentMethodFromCashBankAccount,
  THIRD_PARTY_JOURNAL_REFERENCE_TYPE,
  THIRD_PARTY_VOUCHER_REFERENCE_TYPE,
} from "@/utils/accounting/thirdPartyVoucherCash";
import {
  LOAN_INTEREST_LEDGER,
  LOAN_LEDGER_GROUP,
  isLoanVoucherDescription,
  loanDisbursalLines,
  loanPaymentLines,
  loanVoucherDescription,
  type InterestMethod,
  type JournalLine,
  type LoanPayment,
  type LoanPaymentKind,
  type LoanTerms,
} from "@/utils/accounting/loans";

// loans / loan_payments are newer than the generated Supabase types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = { from: (table: string) => any };
const db = (client?: unknown): LooseClient => (client ?? supabase) as unknown as LooseClient;

export type LoanRow = {
  id: string;
  organization_id: string;
  lender_name: string;
  loan_name: string;
  loan_account_id: string;
  interest_account_id: string | null;
  cash_bank_account_id: string | null;
  principal: number;
  interest_rate: number;
  interest_method: InterestMethod;
  tenure_months: number;
  emi_amount: number;
  disbursed_on: string;
  first_emi_date: string;
  processing_fee: number;
  account_number: string | null;
  disbursal_voucher_id: string | null;
  opening_loan: boolean;
  status: "active" | "closed";
  closed_on: string | null;
  notes: string | null;
  created_at: string;
};

export type LoanPaymentRow = LoanPayment & {
  organization_id: string;
  loan_id: string;
  due_date: string | null;
  cash_bank_account_id: string | null;
  voucher_id: string | null;
  notes: string | null;
  created_at: string;
};

const LOAN_SELECT =
  "id, organization_id, lender_name, loan_name, loan_account_id, interest_account_id, cash_bank_account_id, principal, interest_rate, interest_method, tenure_months, emi_amount, disbursed_on, first_emi_date, processing_fee, account_number, disbursal_voucher_id, opening_loan, status, closed_on, notes, created_at";
const PAYMENT_SELECT =
  "id, organization_id, loan_id, kind, installment_no, due_date, paid_on, amount, principal_amount, interest_amount, cash_bank_account_id, voucher_id, notes, created_at";
const COA_SELECT = "id, organization_id, account_code, account_name, account_type, account_group, parent_account_id, is_system_account";

/** The SQL (142) has not been run yet: the tables are not there. */
export function isLoanTablesMissing(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === "42P01" || e.code === "PGRST205") return true;
  return /relation .*loan(s|_payments).* does not exist|could not find the table .*loan/i.test(e.message || "");
}

const num = (v: unknown) => Number(v) || 0;

function toLoan(r: Record<string, unknown>): LoanRow {
  return {
    ...(r as unknown as LoanRow),
    principal: num(r.principal),
    interest_rate: num(r.interest_rate),
    tenure_months: num(r.tenure_months),
    emi_amount: num(r.emi_amount),
    processing_fee: num(r.processing_fee),
    disbursed_on: String(r.disbursed_on ?? "").slice(0, 10),
    first_emi_date: String(r.first_emi_date ?? "").slice(0, 10),
    status: r.status === "closed" ? "closed" : "active",
    created_at: String(r.created_at ?? ""),
  };
}

function toPayment(r: Record<string, unknown>): LoanPaymentRow {
  return {
    ...(r as unknown as LoanPaymentRow),
    amount: num(r.amount),
    principal_amount: num(r.principal_amount),
    interest_amount: num(r.interest_amount),
    installment_no: r.installment_no == null ? null : num(r.installment_no),
    paid_on: String(r.paid_on ?? "").slice(0, 10),
    created_at: String(r.created_at ?? ""),
  };
}

export const loanTerms = (l: LoanRow): LoanTerms => ({
  principal: l.principal,
  annual_rate: l.interest_rate,
  tenure_months: l.tenure_months,
  interest_method: l.interest_method,
  emi_amount: l.emi_amount,
  first_emi_date: l.first_emi_date,
});

export async function loadLoans(orgId: string, client?: unknown): Promise<LoanRow[]> {
  const rows = await fetchAllRows<Record<string, unknown>>(() =>
    db(client)
      .from("loans")
      .select(LOAN_SELECT)
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true }),
  );
  return rows.map(toLoan);
}

export async function loadLoanPayments(orgId: string, client?: unknown): Promise<LoanPaymentRow[]> {
  const rows = await fetchAllRows<Record<string, unknown>>(() =>
    db(client)
      .from("loan_payments")
      .select(PAYMENT_SELECT)
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("paid_on", { ascending: true })
      .order("created_at", { ascending: true }),
  );
  return rows.map(toPayment);
}

async function insertAccount(
  orgId: string,
  row: { account_name: string; account_type: string; account_group: string },
  client: LooseClient,
): Promise<SeededAccount> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = await allocateThirdPartyAccountCode(orgId, client);
    const { data, error } = await client
      .from("chart_of_accounts")
      .insert({
        organization_id: orgId,
        account_code: code,
        account_name: row.account_name,
        account_type: row.account_type,
        account_group: row.account_group,
        parent_account_id: null,
        is_system_account: false,
      })
      .select(COA_SELECT)
      .single();
    if (!error && data) {
      clearSeedDefaultAccountsCache(orgId);
      return data as SeededAccount;
    }
    lastError = error;
    if (isUniqueAccountCodeViolation(error)) continue;
    throw error;
  }
  throw lastError || new Error(`Could not create the ledger ${row.account_name}`);
}

/** "Interest on Loan" (Indirect Expenses): found by name, else created. */
export async function ensureLoanInterestLedger(orgId: string, accounts: readonly SeededAccount[], client?: unknown): Promise<SeededAccount> {
  const want = LOAN_INTEREST_LEDGER.name.toLowerCase();
  const found = accounts.find((a) => a.account_type === "Expense" && a.account_name.trim().toLowerCase() === want);
  if (found) return found;
  return insertAccount(orgId, { account_name: LOAN_INTEREST_LEDGER.name, account_type: "Expense", account_group: LOAN_INTEREST_LEDGER.group }, db(client));
}

export function createLoanLedger(orgId: string, name: string, client?: unknown): Promise<SeededAccount> {
  return insertAccount(orgId, { account_name: name.trim(), account_type: "Liability", account_group: LOAN_LEDGER_GROUP }, db(client));
}

type CashBank = Pick<SeededAccount, "id" | "account_code" | "account_name">;

/** One voucher + its journal; the voucher is removed again if the journal fails. */
async function postLoanVoucher(
  p: {
    orgId: string;
    voucherType: "receipt" | "payment";
    date: string;
    loanAccountId: string;
    cashBank: CashBank;
    total: number;
    description: string;
    lines: JournalLine[];
  },
  client: LooseClient,
): Promise<{ voucherId: string; voucherNumber: string }> {
  const { data: inserted, error, voucherNumber } = await insertVoucherRetryingNumber(client, {
    type: p.voucherType,
    date: p.date,
    write: (nextNumber: string) =>
      client
        .from("voucher_entries")
        .insert({
          organization_id: p.orgId,
          voucher_number: nextNumber,
          voucher_type: p.voucherType,
          voucher_date: p.date,
          reference_type: THIRD_PARTY_VOUCHER_REFERENCE_TYPE,
          reference_id: p.loanAccountId,
          description: p.description,
          payment_method: paymentMethodFromCashBankAccount(p.cashBank),
          total_amount: p.total,
        })
        .select("id")
        .single() as PromiseLike<{ data: { id: string } | null; error: unknown }>,
  });
  if (error) throw error;
  const voucherId = inserted?.id;
  if (!voucherId) throw new Error("Could not save the voucher");
  try {
    await postJournalEntry({
      organizationId: p.orgId,
      date: p.date,
      referenceType: THIRD_PARTY_JOURNAL_REFERENCE_TYPE,
      referenceId: voucherId,
      description: p.description,
      lines: p.lines,
      client,
    });
  } catch (journalErr) {
    await rollbackStep("loan-voucher:voucher", () => client.from("voucher_entries").delete().eq("id", voucherId), {
      organizationId: p.orgId,
      recordId: voucherId,
    });
    throw journalErr;
  }
  return { voucherId, voucherNumber: String(voucherNumber || "") };
}

async function removeLoanVoucher(orgId: string, voucherId: string, client: LooseClient) {
  await deleteJournalEntryByReference(orgId, THIRD_PARTY_JOURNAL_REFERENCE_TYPE, voucherId, client);
  const { error } = await client
    .from("voucher_entries")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", voucherId)
    .eq("organization_id", orgId)
    .eq("reference_type", THIRD_PARTY_VOUCHER_REFERENCE_TYPE)
    .is("deleted_at", null);
  if (error) throw error;
}

/**
 * Review B22 (Dec 2026): a loan taken before using EzzyERP had no disbursal voucher and nothing
 * else in the books, so its ledger started at zero and the first EMI pushed it negative on the
 * Balance Sheet. It now gets an opening balance (credit, the balance owed when added) in
 * ledger_opening_balances, tagged with the loan so deleting the loan removes it again.
 */
export function loanOpeningBalanceNote(loanId: string, loanName: string): string {
  return `Loan taken before EzzyERP: ${loanName} [loan:${loanId}]`;
}

/**
 * Adds the loan's opening balance, unless the ledger already has one (entered by hand in Ledger
 * opening balances, e.g. as a workaround before this fix): adding a second would count the loan
 * twice. Returns the new row's id, or null when one was already there.
 */
async function addLoanOpeningBalance(
  client: LooseClient,
  p: { orgId: string; loanId: string; loanName: string; accountId: string; asOf: string; amount: number },
): Promise<string | null> {
  const { data: existing, error: existingError } = await client
    .from("ledger_opening_balances")
    .select("id")
    .eq("organization_id", p.orgId)
    .eq("account_id", p.accountId)
    .limit(1);
  if (existingError) throw existingError;
  if (Array.isArray(existing) && existing.length > 0) return null;
  const { data, error } = await client
    .from("ledger_opening_balances")
    .insert({
      organization_id: p.orgId,
      account_id: p.accountId,
      as_of_date: p.asOf,
      debit_amount: 0,
      credit_amount: Math.round(p.amount * 100) / 100,
      notes: loanOpeningBalanceNote(p.loanId, p.loanName),
    })
    .select("id")
    .single();
  if (error || !data) {
    const e = error as { code?: string } | null;
    if (e?.code === "23505") {
      throw new Error("This loan ledger already has an opening balance on that date. Pick another ledger, or change its opening balance in Ledger opening balances.");
    }
    throw error || new Error("Could not save the loan's opening balance");
  }
  return String((data as { id: string }).id);
}

async function removeLoanOpeningBalance(loan: LoanRow, client: LooseClient): Promise<void> {
  const { error } = await client
    .from("ledger_opening_balances")
    .delete()
    .eq("organization_id", loan.organization_id)
    .eq("account_id", loan.loan_account_id)
    .like("notes", `%[loan:${loan.id}]%`);
  if (error) throw error;
}

export type NewLoanInput = {
  orgId: string;
  lenderName: string;
  loanName: string;
  /** An existing "Loans (Liability)" ledger, or null to create one named after the loan. */
  loanAccountId: string | null;
  interestAccountId: string;
  cashBank: CashBank | null;
  principal: number;
  interestRate: number;
  interestMethod: InterestMethod;
  tenureMonths: number;
  emiAmount: number;
  disbursedOn: string;
  firstEmiDate: string;
  processingFee: number;
  accountNumber: string;
  openingLoan: boolean;
  notes: string;
};

export async function createLoan(input: NewLoanInput, clientArg?: unknown): Promise<{ loan: LoanRow; voucherNumber: string }> {
  const client = db(clientArg);
  const { orgId } = input;
  if (!input.lenderName.trim()) throw new Error("Enter the bank / lender name");
  if (!input.loanName.trim()) throw new Error("Enter a name for the loan");
  if (!(input.principal > 0)) throw new Error("Loan amount must be more than zero");
  if (!(input.tenureMonths >= 1)) throw new Error("Enter the number of EMIs (months)");
  if (!(input.emiAmount > 0)) throw new Error("Enter the EMI amount");
  if (!input.openingLoan && !input.cashBank) throw new Error("Select the bank / cash account the loan was received in");
  if (input.processingFee > input.principal) throw new Error("Processing fee cannot be more than the loan");

  const loanAccountId = input.loanAccountId || (await createLoanLedger(orgId, input.loanName, client)).id;

  let voucher: { voucherId: string; voucherNumber: string } | null = null;
  if (!input.openingLoan && input.cashBank) {
    voucher = await postLoanVoucher(
      {
        orgId,
        voucherType: "receipt",
        date: input.disbursedOn,
        loanAccountId,
        cashBank: input.cashBank,
        total: Math.round((input.principal - input.processingFee) * 100) / 100,
        description: loanVoucherDescription("disbursal", input.loanName.trim(), { fee: input.processingFee }),
        lines: loanDisbursalLines({
          loanAccountId,
          bankAccountId: input.cashBank.id,
          interestAccountId: input.interestAccountId,
          principal: input.principal,
          processingFee: input.processingFee,
        }),
      },
      client,
    );
  }

  const { data, error } = await client
    .from("loans")
    .insert({
      organization_id: orgId,
      lender_name: input.lenderName.trim(),
      loan_name: input.loanName.trim(),
      loan_account_id: loanAccountId,
      interest_account_id: input.interestAccountId,
      cash_bank_account_id: input.cashBank?.id ?? null,
      principal: input.principal,
      interest_rate: input.interestRate,
      interest_method: input.interestMethod,
      tenure_months: input.tenureMonths,
      emi_amount: input.emiAmount,
      disbursed_on: input.disbursedOn,
      first_emi_date: input.firstEmiDate,
      processing_fee: input.openingLoan ? 0 : input.processingFee,
      account_number: input.accountNumber.trim() || null,
      disbursal_voucher_id: voucher?.voucherId ?? null,
      opening_loan: input.openingLoan,
      notes: input.notes.trim() || null,
    })
    .select(LOAN_SELECT)
    .single();
  if (error || !data) {
    if (voucher) {
      const vid = voucher.voucherId;
      await rollbackStep("loan:disbursal", () => removeLoanVoucher(orgId, vid, client).then(() => ({ error: null })), {
        organizationId: orgId,
        recordId: vid,
      });
    }
    throw error || new Error("Could not save the loan");
  }
  const loan = toLoan(data as Record<string, unknown>);
  if (input.openingLoan) {
    try {
      await addLoanOpeningBalance(client, {
        orgId,
        loanId: loan.id,
        loanName: loan.loan_name,
        accountId: loanAccountId,
        asOf: input.disbursedOn,
        amount: input.principal,
      });
    } catch (openingErr) {
      await rollbackStep(
        "loan:opening",
        () => client.from("loans").update({ deleted_at: new Date().toISOString() }).eq("id", loan.id).eq("organization_id", orgId),
        { organizationId: orgId, recordId: loan.id },
      );
      throw openingErr;
    }
  }
  return { loan, voucherNumber: voucher?.voucherNumber ?? "" };
}

export type LoanPaymentInput = {
  loan: LoanRow;
  kind: LoanPaymentKind;
  installmentNo: number | null;
  dueDate: string | null;
  paidOn: string;
  principal: number;
  interest: number;
  cashBank: CashBank;
  notes: string;
};

export async function recordLoanPayment(input: LoanPaymentInput, clientArg?: unknown): Promise<{ voucherNumber: string }> {
  const client = db(clientArg);
  const { loan } = input;
  const orgId = loan.organization_id;
  const principal = Math.round(Math.max(0, input.principal) * 100) / 100;
  const interest = Math.round(Math.max(0, input.interest) * 100) / 100;
  const amount = Math.round((principal + interest) * 100) / 100;
  if (!(amount > 0)) throw new Error("Amount must be more than zero");
  if (interest > 0 && !loan.interest_account_id) throw new Error("This loan has no interest ledger");
  if (input.kind === "emi" && !input.installmentNo) throw new Error("Pick the EMI number");

  const description = loanVoucherDescription(input.kind, loan.loan_name, {
    installment_no: input.installmentNo,
    tenure: loan.tenure_months,
    principal,
    interest,
    note: input.notes,
  });
  const { voucherId, voucherNumber } = await postLoanVoucher(
    {
      orgId,
      voucherType: "payment",
      date: input.paidOn,
      loanAccountId: loan.loan_account_id,
      cashBank: input.cashBank,
      total: amount,
      description,
      lines: loanPaymentLines({
        loanAccountId: loan.loan_account_id,
        bankAccountId: input.cashBank.id,
        interestAccountId: loan.interest_account_id || "",
        principal,
        interest,
      }),
    },
    client,
  );

  const { error } = await client.from("loan_payments").insert({
    organization_id: orgId,
    loan_id: loan.id,
    kind: input.kind,
    installment_no: input.kind === "emi" ? input.installmentNo : null,
    due_date: input.dueDate,
    paid_on: input.paidOn,
    amount,
    principal_amount: principal,
    interest_amount: interest,
    cash_bank_account_id: input.cashBank.id,
    voucher_id: voucherId,
    notes: input.notes.trim() || null,
  });
  if (error) {
    await rollbackStep("loan-payment:voucher", () => removeLoanVoucher(orgId, voucherId, client).then(() => ({ error: null })), {
      organizationId: orgId,
      recordId: voucherId,
    });
    if ((error as { code?: string }).code === "23505") throw new Error(`EMI ${input.installmentNo} is already paid`);
    throw error;
  }

  if (input.kind === "closure") {
    const { error: closeErr } = await client
      .from("loans")
      .update({ status: "closed", closed_on: input.paidOn, updated_at: new Date().toISOString() })
      .eq("id", loan.id)
      .eq("organization_id", orgId);
    if (closeErr) throw closeErr;
  }
  return { voucherNumber };
}

/** Undo a payment: its voucher and journal go, the EMI shows as unpaid again. */
export async function undoLoanPayment(payment: LoanPaymentRow, loan: LoanRow, clientArg?: unknown): Promise<void> {
  const client = db(clientArg);
  const orgId = payment.organization_id;
  if (payment.voucher_id) await removeLoanVoucher(orgId, payment.voucher_id, client);
  const { error } = await client
    .from("loan_payments")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", payment.id)
    .eq("organization_id", orgId)
    .is("deleted_at", null);
  if (error) throw error;
  if (payment.kind === "closure" && loan.status === "closed") {
    const { error: reopenErr } = await client
      .from("loans")
      .update({ status: "active", closed_on: null, updated_at: new Date().toISOString() })
      .eq("id", loan.id)
      .eq("organization_id", orgId);
    if (reopenErr) throw reopenErr;
  }
}

/** Mark a fully paid loan closed (no money entry). */
export async function markLoanClosed(loan: LoanRow, closedOn: string, clientArg?: unknown): Promise<void> {
  const { error } = await db(clientArg)
    .from("loans")
    .update({ status: "closed", closed_on: closedOn, updated_at: new Date().toISOString() })
    .eq("id", loan.id)
    .eq("organization_id", loan.organization_id);
  if (error) throw error;
}

/** Remove a loan entered by mistake (only while it has no payments): its "loan received" entry goes too. */
export async function deleteLoan(loan: LoanRow, paymentCount: number, clientArg?: unknown): Promise<void> {
  if (paymentCount > 0) throw new Error("Undo this loan's payments first");
  const client = db(clientArg);
  if (loan.disbursal_voucher_id) await removeLoanVoucher(loan.organization_id, loan.disbursal_voucher_id, client);
  if (loan.opening_loan) await removeLoanOpeningBalance(loan, client);
  const { error } = await client
    .from("loans")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", loan.id)
    .eq("organization_id", loan.organization_id)
    .is("deleted_at", null);
  if (error) throw error;
}

/**
 * Journal lines for a loan voucher that is posted again (restored from the recycle bin, or the
 * ledger backfill): the principal / interest split, not the plain two-line third-party entry.
 * The loan row / payment row comes back with the voucher. Null when the voucher is not a loan
 * voucher (or the loan tables are not there).
 */
export async function loanJournalLinesForVoucher(
  voucher: { id: string; organization_id: string; description?: string | null },
  clientArg?: unknown,
): Promise<JournalLine[] | null> {
  if (!isLoanVoucherDescription(voucher.description)) return null;
  const client = db(clientArg);
  const orgId = voucher.organization_id;

  const { data: payRows, error: payErr } = await client
    .from("loan_payments")
    .select(`${PAYMENT_SELECT}, deleted_at`)
    .eq("organization_id", orgId)
    .eq("voucher_id", voucher.id)
    .order("created_at", { ascending: false })
    .limit(1);
  if (payErr) {
    if (isLoanTablesMissing(payErr)) return null;
    throw payErr;
  }
  const payRow = (payRows as Array<Record<string, unknown>> | null)?.[0];
  if (payRow) {
    const pay = toPayment(payRow);
    const { data: loanRow, error: loanErr } = await client
      .from("loans")
      .select(LOAN_SELECT)
      .eq("id", pay.loan_id)
      .maybeSingle();
    if (loanErr) throw loanErr;
    if (!loanRow || !pay.cash_bank_account_id) return null;
    const loan = toLoan(loanRow as Record<string, unknown>);
    if (payRow.deleted_at) {
      const { error: backErr } = await client.from("loan_payments").update({ deleted_at: null }).eq("id", pay.id);
      if (backErr && (backErr as { code?: string }).code !== "23505") throw backErr;
      if (backErr) return null; // That EMI was paid again since: post the voucher the plain way.
    }
    return loanPaymentLines({
      loanAccountId: loan.loan_account_id,
      bankAccountId: pay.cash_bank_account_id,
      interestAccountId: loan.interest_account_id || "",
      principal: pay.principal_amount,
      interest: pay.interest_amount,
    });
  }

  const { data: loanRows, error: lErr } = await client
    .from("loans")
    .select(`${LOAN_SELECT}, deleted_at`)
    .eq("organization_id", orgId)
    .eq("disbursal_voucher_id", voucher.id)
    .limit(1);
  if (lErr) {
    if (isLoanTablesMissing(lErr)) return null;
    throw lErr;
  }
  const raw = (loanRows as Array<Record<string, unknown>> | null)?.[0];
  if (!raw) return null;
  const loan = toLoan(raw);
  if (!loan.cash_bank_account_id || !loan.interest_account_id) return null;
  if (raw.deleted_at) {
    const { error: backErr } = await client.from("loans").update({ deleted_at: null }).eq("id", loan.id);
    if (backErr) throw backErr;
  }
  return loanDisbursalLines({
    loanAccountId: loan.loan_account_id,
    bankAccountId: loan.cash_bank_account_id,
    interestAccountId: loan.interest_account_id,
    principal: loan.principal,
    processingFee: loan.processing_fee,
  });
}
