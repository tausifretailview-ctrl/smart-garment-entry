import { istCalendarYmd } from "@/lib/localDayBounds";
import { supabase } from "@/integrations/supabase/client";
import { bestEffortWrite, rollbackStep } from "@/lib/rollbackStep";
import { getAccountingEngineSettingsRow } from "@/lib/data/orgSettings";
import {
  type JournalReferenceType,
  type PostJournalEntryInput,
  type PostJournalEntryResult,
  type PostJournalLineInput,
} from "@/utils/accounting/accountingTypes";
import { mergeJournalLines } from "@/utils/accounting/journalLineUtils";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { isOnOrAfterReturnCreditCutover, splitMixCounterTender } from "@/utils/accounting/saleJournalMath";
import { seedDefaultAccounts, type SeededAccount } from "@/utils/accounting/seedDefaultAccounts";
import {
  buildPurchaseJournalV2,
  buildPurchaseReturnJournalV2,
  buildSaleJournalV2,
  buildSaleReturnJournalV2,
  isTallyV2PostingEnabled,
} from "@/utils/accounting/tallyV2JournalPosters";

export type {
  JournalReferenceType,
  PostJournalEntryInput,
  PostJournalEntryResult,
  PostJournalLineInput,
} from "@/utils/accounting/accountingTypes";

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

const getAccountByCode = (accounts: SeededAccount[], code: string) =>
  accounts.find((a) => a.account_code === code);

const findBankLikeAccount = (accounts: SeededAccount[]) => {
  const bankRegex = /(bank|upi|card|settlement|gateway)/i;
  return accounts.find((a) => a.account_type === "Asset" && bankRegex.test(a.account_name));
};

/** Cash (1000) for cash/pay_later; else prefer system 1010 Bank, then any bank-like asset name, else cash. */
function resolveCashOrBankLedgerAccount(
  accounts: SeededAccount[],
  paymentMethod: string | null | undefined
): SeededAccount {
  const cashInHand = getAccountByCode(accounts, "1000");
  if (!cashInHand) {
    throw new Error("Missing chart account Cash in Hand (1000)");
  }
  const pm = (paymentMethod || "").toLowerCase().trim();
  if (["cash", "pay_later", ""].includes(pm)) return cashInHand;
  const bank1010 = getAccountByCode(accounts, "1010");
  if (bank1010) return bank1010;
  return findBankLikeAccount(accounts) || cashInHand;
}

/**
 * Return refund routing for GL:
 * - `cash` → 1000 Cash in Hand
 * - `upi`, `card`, `bank_transfer` (and cheque/other/bank-like) → 1010 Bank Account when present
 * - null / empty / on-account → 1200 AR (sale return credit) or 2000 AP (purchase return debit)
 */
function resolveReturnSettlementAccount(
  accounts: SeededAccount[],
  paymentMethod: string | null | undefined,
  side: "credit_customer" | "debit_supplier"
): SeededAccount {
  const cash = getAccountByCode(accounts, "1000");
  if (!cash) throw new Error("Missing chart account Cash in Hand (1000)");
  const pmRaw = (paymentMethod || "").toLowerCase().trim();
  const pm = pmRaw === "cash_refund" ? "cash" : pmRaw;
  if (pm === "cash") return cash;
  const bankElectronic =
    ["upi", "card", "bank_transfer", "cheque", "other", "bank"].includes(pm) || pm.includes("bank");
  if (bankElectronic) {
    const bank1010 = getAccountByCode(accounts, "1010");
    if (bank1010) return bank1010;
    const found = findBankLikeAccount(accounts);
    if (found) return found;
    return cash;
  }
  if (side === "credit_customer") {
    const ar = getAccountByCode(accounts, "1200");
    if (!ar) throw new Error("Missing chart account Accounts Receivable (1200)");
    return ar;
  }
  const ap = getAccountByCode(accounts, "2000");
  if (!ap) throw new Error("Missing chart account Accounts Payable (2000)");
  return ap;
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string };
  return e?.code === "23505";
}

/** journal_entries.bank_account_id not added yet (bank statement SQL not run). */
function isMissingBankAccountColumn(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return (e?.code === "42703" || e?.code === "PGRST204") && /bank_account_id/i.test(e?.message || "");
}

/** Reads `settings.accounting_engine_enabled` for the org (on unless explicitly false). */
export async function isAccountingEngineOnForOrg(organizationId: string, client: any = supabase): Promise<boolean> {
  if (!organizationId) return false;
  const data = await getAccountingEngineSettingsRow(organizationId, client);
  return isAccountingEngineEnabled(data);
}

/**
 * Single entry point for chart postings: balance check, idempotency by (org, reference_type, reference_id),
 * insert header + lines (rolls back header if line insert fails).
 */
export async function postJournalEntry(params: PostJournalEntryInput): Promise<PostJournalEntryResult> {
  const { organizationId, date, referenceType, referenceId, description, lines } = params;
  const client = params.client ?? supabase;

  if (!organizationId) throw new Error("organizationId is required");
  if (!referenceId) throw new Error("referenceId is required");
  if (!lines?.length) throw new Error("Journal must have at least one line");

  const mergedLines = mergeJournalLines(lines);
  const normalized: Array<{
    account_id: string;
    debit_amount: number;
    credit_amount: number;
    party_type: string | null;
    party_id: string | null;
    party_name_snapshot: string | null;
  }> = [];
  for (const line of mergedLines) {
    const dr = round2(line.debitAmount);
    const cr = round2(line.creditAmount);
    if (dr < 0 || cr < 0) throw new Error("Journal line amounts cannot be negative");
    if ((dr > 0 && cr > 0) || (dr === 0 && cr === 0)) {
      throw new Error("Each journal line must have either debit or credit (not both, not neither)");
    }
    normalized.push({
      account_id: line.accountId,
      debit_amount: dr,
      credit_amount: cr,
      party_type: line.partyType ?? null,
      party_id: line.partyId ?? null,
      party_name_snapshot: line.partyNameSnapshot ?? null,
    });
  }

  const totalDebit = round2(normalized.reduce((s, l) => s + l.debit_amount, 0));
  const totalCredit = round2(normalized.reduce((s, l) => s + l.credit_amount, 0));
  if (totalDebit !== totalCredit) {
    throw new Error(`Journal imbalance: DR ${totalDebit} != CR ${totalCredit}`);
  }
  if (totalDebit <= 0) {
    throw new Error("Journal total must be positive");
  }

  const desc = description.length > 500 ? description.slice(0, 497) + "…" : description;

  const { data: existingRows } = await client
    .from("journal_entries")
    .select("id, reversed_journal_id")
    .eq("organization_id", organizationId)
    .eq("reference_type", referenceType)
    .eq("reference_id", referenceId);

  const originals = (existingRows ?? []).filter((row: { reversed_journal_id?: string | null }) => !row.reversed_journal_id);
  const originalIds = originals.map((row: { id: string }) => row.id);
  let liveOriginalId: string | null = null;
  if (originalIds.length) {
    const { data: reversalRows } = await client
      .from("journal_entries")
      .select("reversed_journal_id")
      .in("reversed_journal_id", originalIds);
    const reversed = new Set(
      (reversalRows ?? []).map((row: { reversed_journal_id: string }) => row.reversed_journal_id)
    );
    const live = originals.find((row: { id: string }) => !reversed.has(row.id));
    liveOriginalId = live?.id ?? null;
  }

  if (liveOriginalId) {
    return { status: "already_exists", journalEntryId: liveOriginalId };
  }

  const header: Record<string, unknown> = {
    organization_id: organizationId,
    date,
    reference_type: referenceType,
    reference_id: referenceId,
    description: desc,
    total_amount: totalDebit,
  };
  if (params.bankAccountId) header.bank_account_id = params.bankAccountId;

  let { data: entry, error: entryErr } = await client
    .from("journal_entries")
    .insert(header)
    .select("id")
    .single();
  if (entryErr && params.bankAccountId && isMissingBankAccountColumn(entryErr)) {
    // Before the bank statement SQL: post without the bank tag (statement falls back to the default bank).
    delete header.bank_account_id;
    ({ data: entry, error: entryErr } = await client
      .from("journal_entries")
      .insert(header)
      .select("id")
      .single());
  }

  if (entryErr) {
    if (isUniqueViolation(entryErr)) {
      // Another save posted this document first (one live journal per document).
      const { data: liveRows } = await client
        .from("journal_entries")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("reference_type", referenceType)
        .eq("reference_id", referenceId)
        .is("reversed_journal_id", null)
        .order("created_at", { ascending: false })
        .limit(1);
      return { status: "already_exists", journalEntryId: (liveRows?.[0]?.id as string | undefined) ?? "" };
    }
    throw entryErr;
  }

  const payload = normalized.map((line) => ({
    journal_entry_id: entry.id,
    account_id: line.account_id,
    debit_amount: line.debit_amount,
    credit_amount: line.credit_amount,
    party_type: line.party_type,
    party_id: line.party_id,
    party_name_snapshot: line.party_name_snapshot,
  }));

  const { error: lineErr } = await client.from("journal_lines").insert(payload);
  if (lineErr) {
    await rollbackStep("journal:entry-without-lines", () => client.from("journal_entries").delete().eq("id", entry.id), {
      recordId: entry.id as string,
    });
    throw lineErr;
  }

  return { status: "created", journalEntryId: entry.id as string };
}

/** Removes a posted journal by business reference (journal_lines cascade). */
export async function deleteJournalEntryByReference(
  organizationId: string,
  referenceType: JournalReferenceType,
  referenceId: string,
  client: any = supabase
): Promise<void> {
  if (!organizationId || !referenceId) return;
  const { error } = await client
    .from("journal_entries")
    .delete()
    .eq("organization_id", organizationId)
    .eq("reference_type", referenceType)
    .eq("reference_id", referenceId);
  if (error) throw error;
}

/**
 * Expense voucher (voucher_entries.id): DR expense ledger (mapped category or 6000), CR Cash/Bank.
 * @param expenseLedgerAccountId Optional chart_of_accounts.id (must be account_type Expense in this org); otherwise 6000 General Expenses.
 */
export async function recordExpenseVoucherJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  amount: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase,
  expenseLedgerAccountId?: string | null
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const paymentAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);

  let expenseAccountId: string;
  if (expenseLedgerAccountId) {
    const { data: mapped, error: mapErr } = await client
      .from("chart_of_accounts")
      .select("id, account_type")
      .eq("id", expenseLedgerAccountId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (mapErr) throw mapErr;
    if (!mapped || mapped.account_type !== "Expense") {
      throw new Error("Mapped ledger account must be an Expense account in this organization");
    }
    expenseAccountId = mapped.id as string;
  } else {
    const expenseAccount = getAccountByCode(systemAccounts, "6000");
    if (!expenseAccount) {
      throw new Error("Missing chart accounts for expense journal (General Expenses 6000)");
    }
    expenseAccountId = expenseAccount.id;
  }

  const lines: PostJournalLineInput[] = [
    { accountId: expenseAccountId, debitAmount: net, creditAmount: 0 },
    { accountId: paymentAccount.id, debitAmount: 0, creditAmount: net },
  ];

  const desc =
    description.trim() || `Expense voucher ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "ExpenseVoucher",
    referenceId: voucherEntryId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Salary payment voucher (voucher_entries.id): DR Salaries & Wages, CR Cash/Bank.
 */
export async function recordSalaryVoucherJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  amount: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const salaryExpense = getAccountByCode(systemAccounts, "6100");

  if (!salaryExpense) {
    throw new Error("Missing chart accounts for salary journal (Salaries & Wages 6100)");
  }

  const paymentAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);

  const lines: PostJournalLineInput[] = [
    { accountId: salaryExpense.id, debitAmount: net, creditAmount: 0 },
    { accountId: paymentAccount.id, debitAmount: 0, creditAmount: net },
  ];

  const desc = description.trim() || `Salary voucher ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "SalaryVoucher",
    referenceId: voucherEntryId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Third-party pay/receive (voucher_entries.id): DR/CR party master + cash/bank.
 * `partyAccountId` is stored on voucher.reference_id; journal reference_id is the voucher row id.
 */
export async function recordThirdPartyVoucherJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  direction: "paid_out" | "received",
  partyAccountId: string,
  cashBankAccountId: string,
  amount: number,
  entryDate: string,
  description: string,
  client: any = supabase,
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");
  if (!partyAccountId) throw new Error("partyAccountId is required");
  if (!cashBankAccountId) throw new Error("cashBankAccountId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const lines: PostJournalLineInput[] =
    direction === "paid_out"
      ? [
          { accountId: partyAccountId, debitAmount: net, creditAmount: 0 },
          { accountId: cashBankAccountId, debitAmount: 0, creditAmount: net },
        ]
      : [
          { accountId: cashBankAccountId, debitAmount: net, creditAmount: 0 },
          { accountId: partyAccountId, debitAmount: 0, creditAmount: net },
        ];

  const desc = description.trim() || `Third-party voucher ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "ThirdPartyVoucher",
    referenceId: voucherEntryId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Customer receipt (voucher_entries.id): DR Cash/Bank + DR settlement discount (6050) as needed, CR AR.
 * Call only when payment_method is not `advance_adjustment`.
 */
export async function recordCustomerReceiptJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  totalAmount: number,
  discountAmount: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const total = round2(totalAmount);
  if (total <= 0) return null;

  const disc = round2(Math.max(0, Math.min(discountAmount, total)));
  const cashPortion = round2(total - disc);
  if (cashPortion < 0) throw new Error("Invalid receipt: discount exceeds total");

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const arAccount = getAccountByCode(systemAccounts, "1200");
  if (!arAccount) {
    throw new Error("Missing chart account Accounts Receivable (1200) for customer receipt");
  }

  // Settlement discount ledger is only required when a discount is actually applied.
  // Full UPI/cash receipts (common on Sales Invoice Dashboard) must not fail solely
  // because 6050 was never created for the org.
  let discountAccount: SeededAccount | undefined;
  if (disc > 0) {
    discountAccount = getAccountByCode(systemAccounts, "6050");
    if (!discountAccount) {
      throw new Error("Missing chart account Settlement Discounts Given (6050) for customer receipt");
    }
  }

  const receiptAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);

  const lines: PostJournalLineInput[] = [];
  if (cashPortion > 0) {
    lines.push({ accountId: receiptAccount.id, debitAmount: cashPortion, creditAmount: 0 });
  }
  if (disc > 0 && discountAccount) {
    lines.push({ accountId: discountAccount.id, debitAmount: disc, creditAmount: 0 });
  }
  lines.push({ accountId: arAccount.id, debitAmount: 0, creditAmount: total });

  const desc = description.trim() || `Customer receipt ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "CustomerReceipt",
    referenceId: voucherEntryId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Supplier payment (voucher_entries.id): DR Accounts Payable (settlement), CR Cash/Bank + CR discount received.
 * `cashAmount` = voucher `total_amount`; `discountAmount` = settlement discount from supplier.
 */
export async function recordSupplierPaymentJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  cashAmount: number,
  discountAmount: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const cash = round2(cashAmount);
  const disc = round2(Math.max(0, discountAmount));
  const settlement = round2(cash + disc);
  if (settlement <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const apAccount = getAccountByCode(systemAccounts, "2000");
  if (!apAccount) {
    throw new Error("Missing chart account Accounts Payable (2000) for supplier payment");
  }

  let discountReceived: SeededAccount | undefined;
  if (disc > 0) {
    discountReceived = getAccountByCode(systemAccounts, "6070");
    if (!discountReceived) {
      throw new Error(
        "Missing chart account Settlement Discounts Received (6070) for supplier payment",
      );
    }
  }

  const paymentAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);

  const lines: PostJournalLineInput[] = [
    { accountId: apAccount.id, debitAmount: settlement, creditAmount: 0 },
  ];
  if (cash > 0) {
    lines.push({ accountId: paymentAccount.id, debitAmount: 0, creditAmount: cash });
  }
  if (disc > 0 && discountReceived) {
    lines.push({ accountId: discountReceived.id, debitAmount: 0, creditAmount: disc });
  }

  const desc = description.trim() || `Supplier payment ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "SupplierPayment",
    referenceId: voucherEntryId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Advance applied to invoice (`payment_method` advance_adjustment on voucher): DR Customer Advances, CR AR.
 */
export async function recordCustomerAdvanceApplicationJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  amount: number,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const advancesAccount = getAccountByCode(systemAccounts, "2150");
  const arAccount = getAccountByCode(systemAccounts, "1200");

  if (!advancesAccount || !arAccount) {
    throw new Error("Missing chart accounts for advance application (Customer Advances 2150 / AR 1200)");
  }

  const lines: PostJournalLineInput[] = [
    { accountId: advancesAccount.id, debitAmount: net, creditAmount: 0 },
    { accountId: arAccount.id, debitAmount: 0, creditAmount: net },
  ];

  const desc = description.trim() || `Advance application ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "CustomerAdvanceApplication",
    referenceId: voucherEntryId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * One CustomerAdvanceApplication journal per advance_adjustment voucher, each for that voucher's
 * own amount, so deleting or restoring one voucher reverses or re-posts just its share.
 */
export async function postAdvanceApplicationJournalsForVouchers(
  voucherIds: string[],
  organizationId: string,
  entryDate: string,
  description: string,
  client: any = supabase
): Promise<void> {
  const ids = [...new Set(voucherIds.filter(Boolean))];
  if (!ids.length) return;
  const { data, error } = await client
    .from("voucher_entries")
    .select("id, total_amount")
    .eq("organization_id", organizationId)
    .in("id", ids);
  if (error) throw error;
  for (const v of (data ?? []) as Array<{ id: string; total_amount: number | null }>) {
    await recordCustomerAdvanceApplicationJournalEntry(
      v.id,
      organizationId,
      Number(v.total_amount ?? 0),
      entryDate,
      description,
      client
    );
  }
}

/**
 * Customer advance booking (`customer_advances` row): DR Cash/Bank, CR Customer Advances (2150).
 */
export async function recordCustomerAdvanceReceiptJournalEntry(
  customerAdvanceId: string,
  organizationId: string,
  amount: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!customerAdvanceId) throw new Error("customerAdvanceId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const advancesAccount = getAccountByCode(systemAccounts, "2150");

  if (!advancesAccount) {
    throw new Error("Missing chart accounts for advance receipt (Customer Advances 2150)");
  }

  const receiptAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);

  const lines: PostJournalLineInput[] = [
    { accountId: receiptAccount.id, debitAmount: net, creditAmount: 0 },
    { accountId: advancesAccount.id, debitAmount: 0, creditAmount: net },
  ];

  const desc = description.trim() || `Advance receipt ${customerAdvanceId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "CustomerAdvanceReceipt",
    referenceId: customerAdvanceId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * After an advance's amount or payment mode is edited, replace its receipt journal from the saved
 * row. Only advances that already had one are re-posted: older advances that never reached the
 * ledger may sit in opening balances instead.
 */
export async function repostCustomerAdvanceReceiptJournal(
  customerAdvanceId: string,
  organizationId: string,
  client: any = supabase
): Promise<void> {
  if (!customerAdvanceId || !(await isAccountingEngineOnForOrg(organizationId, client))) return;
  const { data: existing, error: existingErr } = await client
    .from("journal_entries")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("reference_type", "CustomerAdvanceReceipt")
    .eq("reference_id", customerAdvanceId)
    .limit(1);
  if (existingErr) throw existingErr;
  if (!existing?.length) return;

  const { data: adv, error: advErr } = await client
    .from("customer_advances")
    .select("id, amount, payment_method, advance_date, advance_number, description")
    .eq("id", customerAdvanceId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (advErr) throw advErr;
  if (!adv) return;

  await deleteJournalEntryByReference(organizationId, "CustomerAdvanceReceipt", customerAdvanceId, client);
  await recordCustomerAdvanceReceiptJournalEntry(
    customerAdvanceId,
    organizationId,
    Number(adv.amount ?? 0),
    String(adv.payment_method || "cash"),
    String(adv.advance_date || new Date().toISOString()).slice(0, 10),
    String(adv.description || "").trim() || `Advance ${adv.advance_number ?? ""}`.trim(),
    client
  );
}

/**
 * Customer advance refund paid (`advance_refunds` row): DR Customer Advances (2150), CR Cash/Bank.
 */
export async function recordCustomerAdvanceRefundJournalEntry(
  advanceRefundId: string,
  organizationId: string,
  amount: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!advanceRefundId) throw new Error("advanceRefundId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const advancesAccount = getAccountByCode(systemAccounts, "2150");

  if (!advancesAccount) {
    throw new Error("Missing chart accounts for advance refund (Customer Advances 2150)");
  }

  const paymentAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);

  const lines: PostJournalLineInput[] = [
    { accountId: advancesAccount.id, debitAmount: net, creditAmount: 0 },
    { accountId: paymentAccount.id, debitAmount: 0, creditAmount: net },
  ];

  const desc = description.trim() || `Advance refund ${advanceRefundId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "CustomerAdvanceRefund",
    referenceId: advanceRefundId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Credit note applied to reduce invoice/customer balance (`payment_method` credit_note_adjustment).
 *
 * The return that issued the credit note already posted DR Sales Returns, CR Receivable, so
 * applying it to a bill only matches the customer's credit against the bill and needs no
 * journal. Vouchers created before the cutover keep the old DR Sales Returns, CR Receivable
 * entry so a restore or backfill reproduces what was posted then.
 */
export async function recordCustomerCreditNoteApplicationJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  amount: number,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const { data: voucher, error: voucherErr } = await client
    .from("voucher_entries")
    .select("created_at")
    .eq("id", voucherEntryId)
    .maybeSingle();
  if (voucherErr) throw voucherErr;
  if (isOnOrAfterReturnCreditCutover((voucher as { created_at?: string | null } | null)?.created_at)) {
    return null;
  }

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const returnsAccount = getAccountByCode(systemAccounts, "4050");
  const arAccount = getAccountByCode(systemAccounts, "1200");

  if (!returnsAccount || !arAccount) {
    throw new Error("Missing chart accounts for credit note application (Sales Returns 4050 / AR 1200)");
  }

  const lines: PostJournalLineInput[] = [
    { accountId: returnsAccount.id, debitAmount: net, creditAmount: 0 },
    { accountId: arAccount.id, debitAmount: 0, creditAmount: net },
  ];

  const desc = description.trim() || `Credit note application ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "CustomerCreditNoteApplication",
    referenceId: voucherEntryId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Money paid back to a customer (`voucher_type` payment, `reference_type` customer): credit note
 * refund, overpayment refund, POS exchange refund. DR Receivable (the customer's credit is used up),
 * CR Cash/Bank. A `round_off` voucher is credit the customer gave up: CR Round Off instead.
 * Reference type `Payment` so a voucher delete reverses it (post_journal_reversal_for_voucher_ref).
 * Not for a sale return's own cash refund voucher: that return's journal already credited Cash.
 */
export async function recordCustomerRefundJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  amount: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const arAccount = getAccountByCode(systemAccounts, "1200");
  if (!arAccount) throw new Error("Missing chart account Accounts Receivable (1200) for customer refund");

  const pm = String(paymentMethod || "").toLowerCase().trim();
  const creditAccount =
    pm === "round_off"
      ? getAccountByCode(systemAccounts, "6900")
      : resolveCashOrBankLedgerAccount(systemAccounts, pm || "cash");
  if (!creditAccount) throw new Error("Missing chart account Round Off (6900) for customer refund");

  const desc = description.trim() || `Customer refund ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "Payment",
    referenceId: voucherEntryId,
    description: desc,
    lines: [
      { accountId: arAccount.id, debitAmount: net, creditAmount: 0 },
      { accountId: creditAccount.id, debitAmount: 0, creditAmount: net },
    ],
    client,
  });
  return result.journalEntryId;
}

/**
 * Refund received from a supplier against a purchase credit note (`voucher_type` receipt,
 * `reference_type` supplier): DR Cash/Bank, CR Creditors (the supplier's debit is cleared).
 */
export async function recordSupplierRefundReceiptJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  amount: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(amount);
  if (net <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const apAccount = getAccountByCode(systemAccounts, "2000");
  if (!apAccount) throw new Error("Missing chart account Accounts Payable (2000) for supplier refund");
  const receiptAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod || "cash");

  const desc = description.trim() || `Supplier refund ${voucherEntryId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "Payment",
    referenceId: voucherEntryId,
    description: desc,
    lines: [
      { accountId: receiptAccount.id, debitAmount: net, creditAmount: 0 },
      { accountId: apAccount.id, debitAmount: 0, creditAmount: net },
    ],
    client,
  });
  return result.journalEntryId;
}

type RefundVoucherJournalParams = {
  organizationId: string;
  voucherId: string;
  amount: number;
  paymentMethod: string;
  date: string;
  description: string;
  client?: any;
};

/**
 * Post the journal of a refund voucher that was just saved, when the ledger is on. If posting
 * fails the voucher is removed and the error rethrown, so a refund is never half-recorded.
 */
async function postRefundVoucherJournalOrUndo(
  params: RefundVoucherJournalParams,
  post: (client: any) => Promise<unknown>,
): Promise<void> {
  const client = params.client ?? supabase;
  if (!params.voucherId || !(await isAccountingEngineOnForOrg(params.organizationId, client))) return;
  try {
    await post(client);
  } catch (err) {
    await deleteJournalEntryByReference(params.organizationId, "Payment", params.voucherId, client);
    await rollbackStep("refund:voucher", () => client.from("voucher_entries").delete().eq("id", params.voucherId), { organizationId: params.organizationId, recordId: params.voucherId });
    throw err;
  }
}

/** Customer refund voucher just saved → Dr Debtors, Cr Cash/Bank (see recordCustomerRefundJournalEntry). */
export function postCustomerRefundVoucherJournal(params: RefundVoucherJournalParams): Promise<void> {
  return postRefundVoucherJournalOrUndo(params, (client) =>
    recordCustomerRefundJournalEntry(
      params.voucherId,
      params.organizationId,
      params.amount,
      params.paymentMethod,
      params.date,
      params.description,
      client,
    ),
  );
}

/** Supplier refund receipt just saved → Dr Cash/Bank, Cr Creditors. */
export function postSupplierRefundReceiptJournal(params: RefundVoucherJournalParams): Promise<void> {
  return postRefundVoucherJournalOrUndo(params, (client) =>
    recordSupplierRefundReceiptJournalEntry(
      params.voucherId,
      params.organizationId,
      params.amount,
      params.paymentMethod,
      params.date,
      params.description,
      client,
    ),
  );
}

/**
 * Re-post a refund voucher's journal after a recycle-bin restore, only when the voucher carried one
 * before it was deleted (its delete left a reversed `Payment` journal). Refund vouchers written by a
 * sale return's own cash refund never had one and must stay without, and older refunds were saved
 * before refunds were journaled.
 */
async function repostRefundVoucherIfJournaledBefore(
  voucherId: string,
  orgId: string,
  post: () => Promise<unknown>,
  client: any
): Promise<void> {
  const { data: rows, error } = await client
    .from("journal_entries")
    .select("id")
    .eq("organization_id", orgId)
    .eq("reference_type", "Payment")
    .eq("reference_id", voucherId)
    .limit(1);
  if (error) throw error;
  if (!rows?.length) return;
  await post();
}

/**
 * After recycle-bin restore of `voucher_entries`, repost the chart journal using the same rules as original saves.
 * No-op when accounting is explicitly off or voucher shape has no GL mapping (e.g. customer refund payment without journal).
 */
export async function repostJournalForRestoredVoucher(voucherId: string, client: any = supabase): Promise<void> {
  if (!voucherId) return;

  const { data: v, error: fetchErr } = await client
    .from("voucher_entries")
    .select(
      "id, organization_id, voucher_type, reference_type, reference_id, payment_method, total_amount, discount_amount, description, category, voucher_date"
    )
    .eq("id", voucherId)
    .maybeSingle();

  if (fetchErr) throw fetchErr;
  if (!v?.organization_id) return;

  const settings = await getAccountingEngineSettingsRow(v.organization_id, client);

  if (!isAccountingEngineEnabled(settings as { accounting_engine_enabled?: boolean } | null)) return;

  const vt = String(v.voucher_type || "").toLowerCase();
  const rt = String(v.reference_type || "").toLowerCase();
  const pm = String(v.payment_method || "").toLowerCase();
  const amt = Number(v.total_amount || 0);
  const disc = Number(v.discount_amount || 0);
  const desc = String(v.description || "");
  const vDate =
    v.voucher_date != null ? String(v.voucher_date).slice(0, 10) : istCalendarYmd();
  const orgId = v.organization_id as string;

  if (vt === "expense" || rt === "expense") {
    let ledgerId: string | null | undefined;
    if (v.category) {
      const { data: ec } = await client
        .from("expense_categories")
        .select("ledger_account_id")
        .eq("organization_id", orgId)
        .eq("name", v.category)
        .maybeSingle();
      ledgerId = ec?.ledger_account_id ?? null;
    }
    await recordExpenseVoucherJournalEntry(
      voucherId,
      orgId,
      amt,
      pm || "cash",
      vDate,
      desc || String(v.category || "Expense"),
      client,
      ledgerId ?? null
    );
    return;
  }

  if (vt === "payment" && rt === "employee") {
    await recordSalaryVoucherJournalEntry(voucherId, orgId, amt, pm || "cash", vDate, desc, client);
    return;
  }

  if (rt === "third_party" && (vt === "payment" || vt === "receipt")) {
    // Loans & EMI vouchers: post the principal / interest split again, not the two-line entry.
    const { loanJournalLinesForVoucher } = await import("@/utils/accounting/loanService");
    const loanLines = await loanJournalLinesForVoucher(
      { id: voucherId, organization_id: orgId, description: desc },
      client,
    );
    if (loanLines?.length) {
      await postJournalEntry({
        organizationId: orgId,
        date: vDate,
        referenceType: "ThirdPartyVoucher",
        referenceId: voucherId,
        description: desc || `Loan voucher ${voucherId.slice(0, 8)}`,
        lines: loanLines,
        client,
      });
      return;
    }
  }

  if (vt === "payment" && rt === "third_party") {
    const { data: coaRows, error: coaErr } = await client
      .from("chart_of_accounts")
      .select("id, account_code, account_name, account_type")
      .eq("organization_id", orgId)
      .in("account_code", ["1000", "1010"]);
    if (coaErr) throw coaErr;
    const accounts = (coaRows || []) as Array<{ id: string; account_code: string; account_name: string; account_type: string }>;
    const partyAccountId = String(v.reference_id || "");
    if (!partyAccountId) {
      throw new Error("Third-party voucher missing party reference_id");
    }
    const paymentAccount = resolveCashOrBankLedgerAccount(accounts as any, pm || "cash");
    await recordThirdPartyVoucherJournalEntry(
      voucherId,
      orgId,
      "paid_out",
      partyAccountId,
      paymentAccount.id,
      amt,
      vDate,
      desc,
      client,
    );
    return;
  }

  if (vt === "receipt" && rt === "third_party") {
    const { data: coaRows, error: coaErr } = await client
      .from("chart_of_accounts")
      .select("id, account_code, account_name, account_type")
      .eq("organization_id", orgId)
      .in("account_code", ["1000", "1010"]);
    if (coaErr) throw coaErr;
    const accounts = (coaRows || []) as Array<{ id: string; account_code: string; account_name: string; account_type: string }>;
    const partyAccountId = String(v.reference_id || "");
    if (!partyAccountId) {
      throw new Error("Third-party voucher missing party reference_id");
    }
    const paymentAccount = resolveCashOrBankLedgerAccount(accounts as any, pm || "cash");
    await recordThirdPartyVoucherJournalEntry(
      voucherId,
      orgId,
      "received",
      partyAccountId,
      paymentAccount.id,
      amt,
      vDate,
      desc,
      client,
    );
    return;
  }

  if (vt === "payment" && rt === "supplier") {
    await recordSupplierPaymentJournalEntry(voucherId, orgId, amt, disc, pm || "cash", vDate, desc, client);
    return;
  }

  if (vt === "payment" && rt === "customer") {
    await repostRefundVoucherIfJournaledBefore(
      voucherId,
      orgId,
      () => recordCustomerRefundJournalEntry(voucherId, orgId, amt, pm || "cash", vDate, desc, client),
      client,
    );
    return;
  }

  if (vt === "receipt" && rt === "supplier") {
    await repostRefundVoucherIfJournaledBefore(
      voucherId,
      orgId,
      () => recordSupplierRefundReceiptJournalEntry(voucherId, orgId, amt, pm || "cash", vDate, desc, client),
      client,
    );
    return;
  }

  if (vt === "receipt" && rt === "student_fee") {
    await recordSchoolFeeReceiptJournalEntry(voucherId, orgId, amt, pm || "cash", vDate, desc, client);
    return;
  }

  if (vt === "receipt" && (rt === "customer" || rt === "sale")) {
    // The bill's counter tender written as a voucher: the Sale journal already booked that cash.
    if (rt === "sale" && /^counter payment received for sale/i.test(desc.trim())) return;
    // Book adjustments, not money received: their screens post no journal, so neither does a
    // restore or the backfill (posting them as a receipt put money in Cash / Bank).
    if (pm === "balance_adjustment" || pm === "round_off") return;
    if (pm === "advance_adjustment") {
      await recordCustomerAdvanceApplicationJournalEntry(voucherId, orgId, amt, vDate, desc, client);
      return;
    }
    if (pm === "credit_note_adjustment") {
      await recordCustomerCreditNoteApplicationJournalEntry(voucherId, orgId, amt, vDate, desc, client);
      return;
    }
    // total_amount is the cash received; the AR credit is cash + settlement discount (same as CustomerPaymentTab).
    await recordCustomerReceiptJournalEntry(voucherId, orgId, amt + disc, disc, pm || "cash", vDate, desc, client);
    return;
  }

  console.warn(
    "[repostJournalForRestoredVoucher] No GL rule for restored voucher",
    voucherId,
    v.voucher_type,
    v.reference_type,
    v.payment_method
  );
}

/**
 * Records double-entry for a sale (Tally v2 when Stock-in-Hand 1300 exists).
 */
export async function recordSaleJournalEntry(
  saleId: string,
  organizationId: string,
  arg3: any = supabase,
  arg4?: any,
  arg5?: any,
  arg6?: any,
  arg7?: any
): Promise<string | null> {
  if (!saleId) throw new Error("saleId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const legacyMode = typeof arg3 === "number";
  const client = legacyMode ? (arg6 ?? supabase) : (arg3 ?? supabase);
  const entryDate = legacyMode
    ? typeof arg7 === "string"
      ? arg7
      : undefined
    : typeof arg4 === "string"
      ? arg4
      : undefined;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  if (isTallyV2PostingEnabled(systemAccounts)) {
    const built = await buildSaleJournalV2(saleId, organizationId, client, entryDate);
    if (!built) return null;
    const result = await postJournalEntry({
      organizationId,
      date: built.date,
      referenceType: built.referenceType,
      referenceId: built.referenceId,
      description: built.description,
      lines: built.lines,
      client,
    });
    return result.journalEntryId;
  }

  let netAmount = legacyMode ? Number(arg3) : 0;
  let paidAmount = legacyMode ? Number(arg4 ?? 0) : 0;
  let paymentMethod = legacyMode ? String(arg5 ?? "") : "";
  let cashAmount = 0;
  if (!legacyMode) {
    const { data: sale, error } = await client
      .from("sales")
      .select("net_amount, paid_amount, payment_method, cash_amount")
      .eq("id", saleId)
      .maybeSingle();
    if (error) throw error;
    if (!sale) throw new Error(`Sale not found: ${saleId}`);
    netAmount = Number(sale.net_amount ?? 0);
    paidAmount = Number(sale.paid_amount ?? 0);
    paymentMethod = String(sale.payment_method ?? "");
    cashAmount = Number(sale.cash_amount ?? 0);
  } else if (paymentMethod.toLowerCase().trim() === "multiple") {
    // Mix payment posted with amounts passed in (Sale Bill, POS): the cash part still has to go
    // to Cash in Hand. Without the saved cash column the whole paid amount went to Bank.
    const { data: sale } = await client
      .from("sales")
      .select("cash_amount")
      .eq("id", saleId)
      .maybeSingle();
    cashAmount = Number((sale as { cash_amount?: number | null } | null)?.cash_amount ?? 0);
  }

  const net = round2(netAmount);
  const paid = round2(Math.max(0, Math.min(paidAmount, net)));
  const receivable = round2(Math.max(0, net - paid));
  if (net <= 0) return null;

  const arAccount = getAccountByCode(systemAccounts, "1200");
  const salesRevenue = getAccountByCode(systemAccounts, "4000");
  if (!arAccount || !salesRevenue) {
    throw new Error("Missing required system accounts for journaling (AR/Sales Revenue)");
  }

  const receiptAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);
  const lines: PostJournalLineInput[] = [
    { accountId: salesRevenue.id, debitAmount: 0, creditAmount: net },
  ];
  const tender = splitMixCounterTender({ paymentMethod, counterPaid: paid, cashAmount });
  if (tender.cash > 0) {
    const cashInHand = resolveCashOrBankLedgerAccount(systemAccounts, "cash");
    lines.push({ accountId: cashInHand.id, debitAmount: tender.cash, creditAmount: 0 });
  }
  if (tender.other > 0) lines.push({ accountId: receiptAccount.id, debitAmount: tender.other, creditAmount: 0 });
  if (receivable > 0) lines.push({ accountId: arAccount.id, debitAmount: receivable, creditAmount: 0 });

  const journalDate =
    entryDate && /^\d{4}-\d{2}-\d{2}/.test(entryDate)
      ? entryDate.slice(0, 10)
      : istCalendarYmd();
  const result = await postJournalEntry({
    organizationId,
    date: journalDate,
    referenceType: "Sale",
    referenceId: saleId,
    description: `Auto journal for sale ${saleId}`,
    lines,
    client,
  });
  return result.journalEntryId;
}

/** Post sale GL off the critical save/print path; updates sales.journal_status when done. */
export function postSaleJournalInBackground(
  saleId: string,
  organizationId: string,
  netAmount: number,
  paidAmt: number,
  paymentMethod: string,
  saleDate: string | null | undefined,
  client: any = supabase,
): void {
  void (async () => {
    try {
      const saleJournalDate =
        saleDate != null ? String(saleDate).slice(0, 10) : istCalendarYmd();
      await recordSaleJournalEntry(
        saleId,
        organizationId,
        netAmount,
        paidAmt,
        paymentMethod,
        client,
        saleJournalDate,
      );
      await bestEffortWrite(
        "auto-journal:sale-posted",
        () => client.from("sales").update({ journal_status: "posted", journal_error: null }).eq("id", saleId),
        { organizationId, recordId: saleId },
      );
    } catch (journalErr) {
      console.error("Auto-journal (sale) failed:", journalErr);
      await bestEffortWrite(
        "auto-journal:sale-failed",
        () =>
          client
            .from("sales")
            .update({
              journal_status: "failed",
              journal_error: journalErr instanceof Error ? journalErr.message : "Failed to post journal",
            })
            .eq("id", saleId),
        { organizationId, recordId: saleId },
      );
    }
  })();
}

/**
 * Records double-entry for a purchase bill (Tally v2: Stock-in-Hand + Input GST when 1300 exists).
 */
export async function recordPurchaseJournalEntry(
  purchaseId: string,
  organizationId: string,
  arg3: any = supabase,
  arg4?: any,
  arg5?: any,
  arg6?: any,
  arg7?: any
): Promise<string | null> {
  if (!purchaseId) throw new Error("purchaseId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const legacyMode = typeof arg3 === "number";
  const client = legacyMode ? (arg6 ?? supabase) : (arg3 ?? supabase);
  const entryDate = legacyMode
    ? typeof arg7 === "string"
      ? arg7
      : typeof arg6 === "string"
        ? arg6
        : undefined
    : typeof arg4 === "string"
      ? arg4
      : undefined;
  const paymentMethodOverride = legacyMode
    ? String(arg5 ?? "")
    : typeof arg5 === "string"
      ? arg5
      : null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  if (isTallyV2PostingEnabled(systemAccounts)) {
    const built = await buildPurchaseJournalV2(
      purchaseId,
      organizationId,
      client,
      entryDate,
      paymentMethodOverride
    );
    if (!built) return null;
    const result = await postJournalEntry({
      organizationId,
      date: built.date,
      referenceType: built.referenceType,
      referenceId: built.referenceId,
      description: built.description,
      lines: built.lines,
      client,
    });
    return result.journalEntryId;
  }

  let netAmount = legacyMode ? Number(arg3) : 0;
  let paidAmount = legacyMode ? Number(arg4 ?? 0) : 0;
  let paymentMethod = legacyMode ? String(arg5 ?? "") : "pay_later";
  if (!legacyMode) {
    const { data: bill, error } = await client
      .from("purchase_bills")
      .select("net_amount, paid_amount")
      .eq("id", purchaseId)
      .maybeSingle();
    if (error) throw error;
    if (!bill) throw new Error(`Purchase bill not found: ${purchaseId}`);
    netAmount = Number(bill.net_amount ?? 0);
    paidAmount = Number(bill.paid_amount ?? 0);
  }

  const net = round2(netAmount);
  const paid = round2(Math.max(0, Math.min(paidAmount, net)));
  const payable = round2(Math.max(0, net - paid));
  if (net <= 0) return null;

  const apAccount = getAccountByCode(systemAccounts, "2000");
  const cogsAccount = getAccountByCode(systemAccounts, "5000");
  if (!apAccount || !cogsAccount) {
    throw new Error("Missing required system accounts for journaling (AP/COGS)");
  }

  const paymentAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);
  const lines: PostJournalLineInput[] = [{ accountId: cogsAccount.id, debitAmount: net, creditAmount: 0 }];
  if (paid > 0) lines.push({ accountId: paymentAccount.id, debitAmount: 0, creditAmount: paid });
  if (payable > 0) lines.push({ accountId: apAccount.id, debitAmount: 0, creditAmount: payable });

  const journalDate =
    entryDate && /^\d{4}-\d{2}-\d{2}/.test(entryDate)
      ? entryDate.slice(0, 10)
      : istCalendarYmd();
  const result = await postJournalEntry({
    organizationId,
    date: journalDate,
    referenceType: "Purchase",
    referenceId: purchaseId,
    description: `Auto journal for purchase ${purchaseId}`,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Sale return GL (Tally v2: GST + COGS reversal when 1300 exists).
 */
export async function recordSaleReturnJournalEntry(
  saleReturnId: string,
  organizationId: string,
  netAmount: number,
  refundType: string,
  returnDate: string,
  description: string,
  client: any = supabase,
  paymentMethod?: string | null
) {
  if (!saleReturnId) throw new Error("saleReturnId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  if (isTallyV2PostingEnabled(systemAccounts)) {
    const built = await buildSaleReturnJournalV2(saleReturnId, organizationId, client, paymentMethod);
    if (!built) return null;
    const result = await postJournalEntry({
      organizationId,
      date: built.date,
      referenceType: built.referenceType,
      referenceId: built.referenceId,
      description: description.trim() || built.description,
      lines: built.lines,
      client,
    });
    return result.journalEntryId;
  }

  const net = round2(netAmount);
  if (net <= 0) return null;

  const rt = (refundType || "").toLowerCase().trim();
  if (rt === "exchange") return null;

  const returnsAccount = getAccountByCode(systemAccounts, "4050");
  if (!returnsAccount) {
    throw new Error("Missing chart account Sales Returns & Allowances (4050)");
  }

  const effectivePm =
    paymentMethod != null && String(paymentMethod).trim() !== ""
      ? paymentMethod
      : rt === "cash_refund"
        ? "cash"
        : null;
  const creditAccount = resolveReturnSettlementAccount(systemAccounts, effectivePm, "credit_customer");

  const lines: PostJournalLineInput[] = [
    { accountId: returnsAccount.id, debitAmount: net, creditAmount: 0 },
    { accountId: creditAccount.id, debitAmount: 0, creditAmount: net },
  ];

  const desc = description.trim() || `Sale return ${saleReturnId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: returnDate,
    referenceType: "SaleReturn",
    referenceId: saleReturnId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Purchase return GL (Tally v2: stock + input GST reversal when 1300 exists).
 */
export async function recordPurchaseReturnJournalEntry(
  purchaseReturnId: string,
  organizationId: string,
  netAmount: number,
  returnDate: string,
  description: string,
  client: any = supabase,
  paymentMethod?: string | null
) {
  if (!purchaseReturnId) throw new Error("purchaseReturnId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  if (isTallyV2PostingEnabled(systemAccounts)) {
    const built = await buildPurchaseReturnJournalV2(purchaseReturnId, organizationId, client, paymentMethod);
    if (!built) return null;
    const result = await postJournalEntry({
      organizationId,
      date: built.date,
      referenceType: built.referenceType,
      referenceId: built.referenceId,
      description: description.trim() || built.description,
      lines: built.lines,
      client,
    });
    return result.journalEntryId;
  }

  const net = round2(netAmount);
  if (net <= 0) return null;

  const purchaseReturnsAccount = getAccountByCode(systemAccounts, "5050");
  if (!purchaseReturnsAccount) {
    throw new Error("Missing chart account Purchase Returns (5050)");
  }

  const debitAccount = resolveReturnSettlementAccount(systemAccounts, paymentMethod ?? null, "debit_supplier");

  const lines: PostJournalLineInput[] = [
    { accountId: debitAccount.id, debitAmount: net, creditAmount: 0 },
    { accountId: purchaseReturnsAccount.id, debitAmount: 0, creditAmount: net },
  ];

  const desc = description.trim() || `Purchase return ${purchaseReturnId.slice(0, 8)}`;
  const result = await postJournalEntry({
    organizationId,
    date: returnDate,
    referenceType: "PurchaseReturn",
    referenceId: purchaseReturnId,
    description: desc,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * Cash-basis school fee receipt: DR Cash/Bank, CR School Fee Income (4100 or 4000).
 * `reference_id` = voucher_entries.id for reversal via delete_fee_receipt.
 */
export async function recordSchoolFeeReceiptJournalEntry(
  voucherEntryId: string,
  organizationId: string,
  grandTotal: number,
  paymentMethod: string,
  entryDate: string,
  description: string,
  client: any = supabase
) {
  if (!voucherEntryId) throw new Error("voucherEntryId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const net = round2(grandTotal);
  if (net <= 0) return null;

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const feeIncome = getAccountByCode(systemAccounts, "4100") || getAccountByCode(systemAccounts, "4000");

  if (!feeIncome) {
    throw new Error("Missing chart accounts for fee journal (School Fee Income)");
  }

  const receiptAccount = resolveCashOrBankLedgerAccount(systemAccounts, paymentMethod);

  const lines: PostJournalLineInput[] = [
    { accountId: feeIncome.id, debitAmount: 0, creditAmount: net },
    { accountId: receiptAccount.id, debitAmount: net, creditAmount: 0 },
  ];

  const result = await postJournalEntry({
    organizationId,
    date: entryDate,
    referenceType: "StudentFeeReceipt",
    referenceId: voucherEntryId,
    description,
    lines,
    client,
  });
  return result.journalEntryId;
}

/**
 * School student fee balance adjustment (student_balance_audit.id):
 * - Due decreases (discount / waiver / set lower): DR Fee Discounts (4060), CR AR (1200).
 * - Due increases (late fee / set higher): DR AR (1200), CR Late Fees & Penalties (4070).
 * `dueDelta` = new pending due − old pending due (same sign as economic effect on receivable).
 */
export async function recordStudentFeeAdjustmentJournalEntry(
  adjustmentId: string,
  organizationId: string,
  entryDate: string,
  dueDelta: number,
  reason: string,
  client: any = supabase
): Promise<{ journalEntryId: string | null; status: "posted" | "skipped" | "noop" }> {
  if (!adjustmentId) throw new Error("adjustmentId is required");
  if (!organizationId) throw new Error("organizationId is required");

  const delta = round2(dueDelta);
  if (delta === 0) {
    return { journalEntryId: null, status: "noop" };
  }

  const settings = await getAccountingEngineSettingsRow(organizationId, client);

  if (!isAccountingEngineEnabled(settings as { accounting_engine_enabled?: boolean } | null)) {
    return { journalEntryId: null, status: "skipped" };
  }

  const systemAccounts = await seedDefaultAccounts(organizationId, client);
  const ar = getAccountByCode(systemAccounts, "1200");
  if (!ar) throw new Error("Missing chart account Accounts Receivable (1200)");

  const discountExpense =
    getAccountByCode(systemAccounts, "4060") || getAccountByCode(systemAccounts, "6050");
  const lateFeeRevenue =
    getAccountByCode(systemAccounts, "4070") ||
    getAccountByCode(systemAccounts, "4100") ||
    getAccountByCode(systemAccounts, "4000");

  const amount = round2(Math.abs(delta));
  const descBase = (reason || "Student fee balance adjustment").trim();
  const desc = descBase.length > 500 ? descBase.slice(0, 497) + "…" : descBase;

  let lines: PostJournalLineInput[];
  if (delta < 0) {
    if (!discountExpense) {
      throw new Error("Missing chart account Fee Discounts (4060) or Settlement Discounts (6050)");
    }
    lines = [
      { accountId: discountExpense.id, debitAmount: amount, creditAmount: 0 },
      { accountId: ar.id, debitAmount: 0, creditAmount: amount },
    ];
  } else {
    if (!lateFeeRevenue) {
      throw new Error("Missing chart account Late Fees (4070) or fee/revenue fallback");
    }
    lines = [
      { accountId: ar.id, debitAmount: amount, creditAmount: 0 },
      { accountId: lateFeeRevenue.id, debitAmount: 0, creditAmount: amount },
    ];
  }

  const result = await postJournalEntry({
    organizationId,
    date: entryDate.slice(0, 10),
    referenceType: "StudentFeeBalanceAdjustment",
    referenceId: adjustmentId,
    description: desc,
    lines,
    client,
  });
  return { journalEntryId: result.journalEntryId, status: "posted" };
}
