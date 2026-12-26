import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { fetchOrganizationReceivablesSummary } from "@/utils/organizationReceivables";
import { fetchAllSaleItems, fetchSaleReturnItemsByIds, fetchVariantsByIds } from "@/utils/fetchAllRows";
import { format, parseISO, subDays } from "date-fns";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { saleDayEndIso, saleDayStartIso } from "@/lib/localDayBounds";
import {
  fetchTransferValueLines,
  sumTransferValue,
  type TransferValueLine,
} from "@/lib/stockTransferStockReport";

export interface TrialBalanceEntry {
  accountName: string;
  accountType: string;
  debit: number;
  credit: number;
}

export interface ExpenseCategory {
  category: string;
  amount: number;
}

export interface ProfitLossData {
  // Revenue
  grossSales: number;
  salesReturns: number;
  netSales: number;
  
  // COGS (GST-exclusive)
  openingStock: number;
  purchases: number;
  purchasesGST: number; // For reference only
  purchaseReturns: number;
  /** Stock received from / sent to the owner's other shop in the period, at cost. */
  transfersIn: number;
  transfersOut: number;
  closingStock: number;
  cogs: number;
  
  // Gross Profit
  grossProfit: number;
  isGrossLoss: boolean;
  
  // Expenses by Category
  expensesByCategory: ExpenseCategory[];
  employeeSalaries: number;
  totalExpenses: number;
  
  // Net Profit
  netProfit: number;
  isNetLoss: boolean;
  profitMargin: number;
  
  // Metadata
  warnings: string[];
  generatedAt: string;
  periodLabel: string;
}

export interface BalanceSheetData {
  assets: {
    cashBank: number;
    accountsReceivable: number;
    inventory: number;
    totalAssets: number;
  };
  liabilities: {
    accountsPayable: number;
    gstPayable: number;
    /** Unused customer advances / overpayments held (Cr balances owed back). */
    customerCredits: number;
    totalLiabilities: number;
  };
  equity: {
    openingCapital: number;
    netProfit: number;
    closingCapital: number;
  };
}

export interface NetProfitSummary {
  // Revenue Section
  totalSales: number;
  salesReturns: number;
  netRevenue: number;
  
  // COGS Section (from actual sold items)
  cogsFromSaleItems: number;
  
  // Gross Profit
  grossProfit: number;
  isGrossLoss: boolean;
  
  // GST Section
  outputGST: number;
  inputGST: number;
  netGSTLiability: number;
  
  // Expenses
  totalExpenses: number;
  
  // Final Calculation
  netProfit: number;
  isNetLoss: boolean;
  profitMarginPercent: number;
  
  // Period info
  periodLabel: string;
  generatedAt: string;
}

export interface GlTrialBalanceEntry {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  accountGroup: string | null;
  movementDebit: number;
  movementCredit: number;
  debit: number;
  credit: number;
}

/** Earliest date used for cumulative GL reports (inclusive). */
export const GL_CUMULATIVE_FROM_DATE = "1900-01-01";

/** Normalize to yyyy-MM-dd for journal_entries.date filters and RPC args. */
export function normalizeGlDate(isoOrDate: string): string {
  return isoOrDate.length >= 10 ? isoOrDate.slice(0, 10) : isoOrDate;
}

function mapGlTrialRow(r: Record<string, unknown>): GlTrialBalanceEntry {
  return {
    accountId: String(r.account_id ?? ""),
    accountCode: String(r.account_code ?? ""),
    accountName: String(r.account_name ?? ""),
    accountType: String(r.account_type ?? ""),
    accountGroup: r.account_group != null ? String(r.account_group) : null,
    movementDebit: Number(r.movement_debit ?? 0),
    movementCredit: Number(r.movement_credit ?? 0),
    debit: Number(r.trial_debit ?? 0),
    credit: Number(r.trial_credit ?? 0),
  };
}

/** Inclusive journal date range on the GL. */
export async function calculateGlTrialBalanceForRange(
  organizationId: string,
  fromDate: string,
  toDate: string
): Promise<GlTrialBalanceEntry[]> {
  const { data, error } = await supabase.rpc("get_gl_trial_balance", {
    p_org_id: organizationId,
    p_from_date: normalizeGlDate(fromDate),
    p_to_date: normalizeGlDate(toDate),
  });
  if (error) throw error;
  const rows = (data ?? []) as Record<string, unknown>[];
  return rows.map(mapGlTrialRow);
}

/** Cumulative GL trial balance from journal_lines through as-of date (posted journals only). */
export async function calculateGlTrialBalance(
  organizationId: string,
  asOfDate: string
): Promise<GlTrialBalanceEntry[]> {
  return calculateGlTrialBalanceForRange(organizationId, GL_CUMULATIVE_FROM_DATE, normalizeGlDate(asOfDate));
}

export interface GlAccountLedgerRow {
  lineSeq: number;
  entryDate: string;
  createdAt: string | null;
  journalEntryId: string | null;
  journalLineId: string | null;
  referenceType: string;
  referenceId: string | null;
  description: string | null;
  partyType: string | null;
  partyId: string | null;
  partyNameSnapshot: string | null;
  debitAmount: number;
  creditAmount: number;
  runningBalance: number;
}

/** Posted lines for one chart account with opening (if non-zero) and running balance. */
export async function calculateGlAccountLedger(
  organizationId: string,
  accountId: string,
  fromDate: string,
  toDate: string,
  partyId?: string | null
): Promise<GlAccountLedgerRow[]> {
  const { data, error } = await supabase.rpc("get_gl_account_ledger", {
    p_org_id: organizationId,
    p_account_id: accountId,
    p_from_date: normalizeGlDate(fromDate),
    p_to_date: normalizeGlDate(toDate),
    p_party_id: partyId ?? undefined,
  });
  if (error) throw error;
  const rows = (data ?? []) as Record<string, unknown>[];
  return rows.map((r) => ({
    lineSeq: Number(r.line_seq ?? 0),
    entryDate: String(r.entry_date ?? "").slice(0, 10),
    createdAt: r.created_at != null ? String(r.created_at) : null,
    journalEntryId: r.journal_entry_id != null ? String(r.journal_entry_id) : null,
    journalLineId: r.journal_line_id != null ? String(r.journal_line_id) : null,
    referenceType: String(r.reference_type ?? ""),
    referenceId: r.reference_id != null ? String(r.reference_id) : null,
    description: r.description != null ? String(r.description) : null,
    partyType: r.party_type != null ? String(r.party_type) : null,
    partyId: r.party_id != null ? String(r.party_id) : null,
    partyNameSnapshot: r.party_name_snapshot != null ? String(r.party_name_snapshot) : null,
    debitAmount: Number(r.debit_amount ?? 0),
    creditAmount: Number(r.credit_amount ?? 0),
    runningBalance: Number(r.running_balance ?? 0),
  }));
}

export interface GlPnlLine {
  accountCode: string;
  accountName: string;
  amount: number;
}

/** GL P&amp;L from journal lines only (strict period, Revenue + Expense). */
export interface GlProfitAndLossReport {
  revenueLines: GlPnlLine[];
  expenseLines: GlPnlLine[];
  totalRevenue: number;
  totalExpenses: number;
  netProfit: number;
  isNetLoss: boolean;
  periodLabel: string;
  generatedAt: string;
}

/** GL trial rows for an inclusive date range via the same RPC as the GL Trial Balance tab. */
async function fetchGlTrialRows(
  client: SupabaseClient<Database>,
  organizationId: string,
  fromDate: string,
  toDate: string
): Promise<GlTrialBalanceEntry[]> {
  const { data, error } = await client.rpc("get_gl_trial_balance", {
    p_org_id: organizationId,
    p_from_date: normalizeGlDate(fromDate),
    p_to_date: normalizeGlDate(toDate),
  });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(mapGlTrialRow);
}

/**
 * Period-only P&amp;L: posted journal lines (plus ledger opening balances dated in the range) between fromDate
 * and toDate, inclusive, from the get_gl_trial_balance RPC. Revenue: Σ credits − Σ debits per account. Expenses: Σ debits − Σ credits per account. Net profit = total revenue − total expenses.
 */
export async function fetchProfitAndLoss(
  organizationId: string,
  fromDate: string,
  toDate: string,
  client: SupabaseClient<Database>
): Promise<GlProfitAndLossReport> {
  const from = normalizeGlDate(fromDate);
  const to = normalizeGlDate(toDate);
  const rows = await fetchGlTrialRows(client, organizationId, from, to);
  return buildGlProfitAndLossFromTrial(rows, from, to);
}

/**
 * P&amp;L from GL trial rows (movement on Revenue / Expense accounts). Uses the same aggregation as the
 * GL Trial Balance tab, so ledger opening balances are included and the three GL reports always agree.
 */
export function buildGlProfitAndLossFromTrial(
  rows: GlTrialBalanceEntry[],
  fromDate: string,
  toDate: string
): GlProfitAndLossReport {
  const round2 = (x: number) => Math.round(x * 100) / 100;
  const byCode = (a: GlPnlLine, b: GlPnlLine) => a.accountCode.localeCompare(b.accountCode);
  const revenueLines: GlPnlLine[] = [];
  const expenseLines: GlPnlLine[] = [];

  for (const r of rows) {
    if (r.accountType === "Revenue") {
      const amount = round2(r.movementCredit - r.movementDebit);
      if (Math.abs(amount) > 0.0001) {
        revenueLines.push({ accountCode: r.accountCode, accountName: r.accountName, amount });
      }
    } else if (r.accountType === "Expense") {
      const amount = round2(r.movementDebit - r.movementCredit);
      if (Math.abs(amount) > 0.0001) {
        expenseLines.push({ accountCode: r.accountCode, accountName: r.accountName, amount });
      }
    }
  }
  revenueLines.sort(byCode);
  expenseLines.sort(byCode);

  const totalRevenue = round2(revenueLines.reduce((s, l) => s + l.amount, 0));
  const totalExpenses = round2(expenseLines.reduce((s, l) => s + l.amount, 0));
  const netProfit = round2(totalRevenue - totalExpenses);

  return {
    revenueLines,
    expenseLines,
    totalRevenue,
    totalExpenses,
    netProfit,
    isNetLoss: netProfit < 0,
    periodLabel: `${fromDate} → ${toDate}`,
    generatedAt: format(new Date(), "dd MMM yyyy, hh:mm a"),
  };
}

export interface GlBalanceSheetReport {
  assetLines: GlBsLine[];
  liabilityLines: GlBsLine[];
  /** Equity from chart accounts only (posted journals). */
  equityLinesPosted: GlBsLine[];
  /**
   * Cumulative unclosed P&amp;L (same as fetchProfitAndLoss from GL_CUMULATIVE_FROM_DATE through as-of)
   * shown under equity so Assets = Liabilities + Equity.
   */
  retainedEarningsLine: GlBsLine;
  /** FY-to-as-of net profit (P&amp;L logic) for the financial year containing as-of. */
  currentYearProfit: number;
  currentYearFyLabel: string;
  totalAssets: number;
  totalLiabilities: number;
  /** Posted equity + retained earnings line. */
  totalEquity: number;
  totalEquityPosted: number;
  isBalanced: boolean;
  balanceDifference: number;
  asOfLabel: string;
  generatedAt: string;
}

/**
 * GL cumulative balance sheet through as-of: Asset, Liability, and Equity balances from the get_gl_trial_balance
 * RPC (posted journal lines + ledger opening balances) from {@link GL_CUMULATIVE_FROM_DATE} through
 * {@code asOfDate} (inclusive), then adds a synthetic equity line
 * &quot;Retained earnings / current year profit&quot; equal to cumulative unclosed P&amp;L so the sheet balances.
 * Current-year profit (FY containing as-of) is exposed separately for disclosure.
 *
 * (Operational balance sheet uses {@link calculateBalanceSheet}.)
 */
export async function fetchGlBalanceSheet(
  organizationId: string,
  asOfDate: string,
  client: SupabaseClient<Database>
): Promise<GlBalanceSheetReport> {
  const asOf = normalizeGlDate(asOfDate);
  const fy = getIndiaFinancialYearContainingDate(asOf);
  const [cumulativeRows, fyRows] = await Promise.all([
    fetchGlTrialRows(client, organizationId, GL_CUMULATIVE_FROM_DATE, asOf),
    fetchGlTrialRows(client, organizationId, fy.fromDate, asOf),
  ]);
  return buildGlBalanceSheetReport(cumulativeRows, fyRows, asOf, fy.label);
}

/**
 * Balance sheet from cumulative GL trial rows. Revenue / Expense rows are rolled into the retained-earnings
 * line; {@code fyRows} (FY start → as-of) only feed the current-year profit disclosure.
 */
export function buildGlBalanceSheetReport(
  cumulativeRows: GlTrialBalanceEntry[],
  fyRows: GlTrialBalanceEntry[],
  asOf: string,
  fyLabel: string
): GlBalanceSheetReport {
  const round2 = (x: number) => Math.round(x * 100) / 100;
  const BAL_TOL = 0.02;

  const bs = buildGlBalanceSheetFromTrial(cumulativeRows, asOf);
  const plLife = buildGlProfitAndLossFromTrial(cumulativeRows, GL_CUMULATIVE_FROM_DATE, asOf);
  const plCy = buildGlProfitAndLossFromTrial(fyRows, asOf, asOf);

  const retainedAmount = round2(plLife.netProfit);
  const retainedEarningsLine: GlBsLine = {
    accountCode: "—",
    accountName: "Retained earnings / current year profit",
    amount: retainedAmount,
  };

  const totalEquity = round2(bs.totalEquity + retainedAmount);
  const balanceDifference = round2(bs.totalAssets - bs.totalLiabilities - totalEquity);

  return {
    assetLines: bs.assetLines,
    liabilityLines: bs.liabilityLines,
    equityLinesPosted: bs.equityLines,
    retainedEarningsLine,
    currentYearProfit: round2(plCy.netProfit),
    currentYearFyLabel: fyLabel,
    totalAssets: bs.totalAssets,
    totalLiabilities: bs.totalLiabilities,
    totalEquity,
    totalEquityPosted: bs.totalEquity,
    isBalanced: Math.abs(balanceDifference) <= BAL_TOL,
    balanceDifference,
    asOfLabel: asOf,
    generatedAt: format(new Date(), "dd MMM yyyy, hh:mm a"),
  };
}

/** Alias for spec / callers expecting the name `fetchBalanceSheet` (GL only; operational BS uses {@link calculateBalanceSheet}). */
export const fetchBalanceSheet = fetchGlBalanceSheet;

export interface GlPnlSummary {
  revenueLines: GlPnlLine[];
  cogsLines: GlPnlLine[];
  opexLines: GlPnlLine[];
  totalRevenue: number;
  totalCogs: number;
  totalOpex: number;
  grossProfit: number;
  netProfit: number;
  isNetLoss: boolean;
  periodLabel: string;
  generatedAt: string;
}

function leadingAccountCodeNumber(code: string): number | null {
  const m = /^(\d+)/.exec(String(code).trim());
  if (!m) return null;
  return parseInt(m[1], 10);
}

/** COGS-style expense accounts (5xxx) vs other operating expenses (6xxx+). */
export function isGlCogsAccountCode(accountCode: string): boolean {
  const n = leadingAccountCodeNumber(accountCode);
  return n !== null && n >= 5000 && n < 6000;
}

/** Period P&L from GL trial rows (Revenue / Expense movement only). */
export function buildGlPnlSummaryFromTrial(
  rows: GlTrialBalanceEntry[],
  fromDate: string,
  toDate: string
): GlPnlSummary {
  const round2 = (x: number) => Math.round(x * 100) / 100;
  const revAmt = (r: GlTrialBalanceEntry) => round2(r.movementCredit - r.movementDebit);
  const expAmt = (r: GlTrialBalanceEntry) => round2(r.movementDebit - r.movementCredit);

  const revenueLines: GlPnlLine[] = [];
  const cogsLines: GlPnlLine[] = [];
  const opexLines: GlPnlLine[] = [];

  for (const r of rows) {
    if (r.accountType === "Revenue") {
      const amount = revAmt(r);
      if (Math.abs(amount) > 0.0001) {
        revenueLines.push({ accountCode: r.accountCode, accountName: r.accountName, amount });
      }
    } else if (r.accountType === "Expense") {
      const amount = expAmt(r);
      if (Math.abs(amount) <= 0.0001) continue;
      const line = { accountCode: r.accountCode, accountName: r.accountName, amount };
      if (isGlCogsAccountCode(r.accountCode)) cogsLines.push(line);
      else opexLines.push(line);
    }
  }

  const sumLines = (lines: GlPnlLine[]) => round2(lines.reduce((s, l) => s + l.amount, 0));
  const totalRevenue = sumLines(revenueLines);
  const totalCogs = sumLines(cogsLines);
  const totalOpex = sumLines(opexLines);
  const grossProfit = round2(totalRevenue - totalCogs);
  const netProfit = round2(grossProfit - totalOpex);

  revenueLines.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  cogsLines.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  opexLines.sort((a, b) => a.accountCode.localeCompare(b.accountCode));

  return {
    revenueLines,
    cogsLines,
    opexLines,
    totalRevenue,
    totalCogs,
    totalOpex,
    grossProfit,
    netProfit,
    isNetLoss: netProfit < 0,
    periodLabel: `${fromDate} → ${toDate}`,
    generatedAt: format(new Date(), "dd MMM yyyy, hh:mm a"),
  };
}

export interface GlBsLine {
  accountCode: string;
  accountName: string;
  amount: number;
}

export interface GlBalanceSheetFromTrial {
  assetLines: GlBsLine[];
  liabilityLines: GlBsLine[];
  equityLines: GlBsLine[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  asOfLabel: string;
}

/** BS snapshot from cumulative GL rows (permanent accounts only). */
export function buildGlBalanceSheetFromTrial(
  rows: GlTrialBalanceEntry[],
  asOfDate: string
): GlBalanceSheetFromTrial {
  const round2 = (x: number) => Math.round(x * 100) / 100;
  const netForBs = (r: GlTrialBalanceEntry): number => {
    if (r.accountType === "Asset") return round2(r.movementDebit - r.movementCredit);
    if (r.accountType === "Liability" || r.accountType === "Equity") {
      return round2(r.movementCredit - r.movementDebit);
    }
    return 0;
  };

  const assetLines: GlBsLine[] = [];
  const liabilityLines: GlBsLine[] = [];
  const equityLines: GlBsLine[] = [];

  for (const r of rows) {
    const amount = netForBs(r);
    if (Math.abs(amount) <= 0.0001) continue;
    const line = { accountCode: r.accountCode, accountName: r.accountName, amount };
    if (r.accountType === "Asset") assetLines.push(line);
    else if (r.accountType === "Liability") liabilityLines.push(line);
    else if (r.accountType === "Equity") equityLines.push(line);
  }

  const sumAmt = (lines: GlBsLine[]) => round2(lines.reduce((s, l) => s + l.amount, 0));
  assetLines.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  liabilityLines.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  equityLines.sort((a, b) => a.accountCode.localeCompare(b.accountCode));

  return {
    assetLines,
    liabilityLines,
    equityLines,
    totalAssets: sumAmt(assetLines),
    totalLiabilities: sumAmt(liabilityLines),
    totalEquity: sumAmt(equityLines),
    asOfLabel: asOfDate,
  };
}

const roundMoney = (n: number) => Math.round(n * 100) / 100;

type VoucherDateFilter =
  | { asOfDate: string }
  | { fromDate: string; toDate: string };

/** Operating expense vouchers (voucher_type = expense). */
export async function fetchVoucherExpenseTotal(
  organizationId: string,
  dateFilter: VoucherDateFilter,
): Promise<number> {
  // Every row, past the server's 1,000-row limit (like salaries below).
  const data = await fetchAllRows<{ id: string; total_amount: number | null }>(() => {
    let query = supabase
      .from("voucher_entries")
      .select("id, total_amount")
      .eq("organization_id", organizationId)
      .eq("voucher_type", "expense")
      .is("deleted_at", null);
    if ("asOfDate" in dateFilter) {
      query = query.lte("voucher_date", dateFilter.asOfDate);
    } else {
      query = query
        .gte("voucher_date", dateFilter.fromDate)
        .lte("voucher_date", dateFilter.toDate);
    }
    return query.order("id");
  });
  return roundMoney(data.reduce((sum, row) => sum + Number(row.total_amount || 0), 0));
}

/** Employee salary payments (payment vouchers with reference_type = employee). */
export async function fetchEmployeeSalaryTotal(
  organizationId: string,
  dateFilter: VoucherDateFilter,
): Promise<number> {
  // Review B23: every row, past the server's 1,000-row limit.
  const data = await fetchAllRows<{ id: string; total_amount: number | null }>(() => {
    let query = supabase
      .from("voucher_entries")
      .select("id, total_amount")
      .eq("organization_id", organizationId)
      .eq("voucher_type", "payment")
      .eq("reference_type", "employee")
      .is("deleted_at", null);
    if ("asOfDate" in dateFilter) {
      query = query.lte("voucher_date", dateFilter.asOfDate);
    } else {
      query = query
        .gte("voucher_date", dateFilter.fromDate)
        .lte("voucher_date", dateFilter.toDate);
    }
    return query.order("id");
  });
  return roundMoney(
    data.reduce(
      (sum, row) => sum + Number((row as { total_amount?: number }).total_amount || 0),
      0,
    ),
  );
}

function pushSignedTrialEntry(
  entries: TrialBalanceEntry[],
  accountName: string,
  accountType: string,
  signedAmount: number,
) {
  const amt = roundMoney(signedAmount);
  if (Math.abs(amt) < 0.005) return;
  entries.push({
    accountName,
    accountType,
    debit: amt > 0 ? amt : 0,
    credit: amt < 0 ? Math.abs(amt) : 0,
  });
}

/** Cash from receipts/payments; expense vouchers are deducted separately (not in RPC cash_balance). */
export async function fetchOperationalCashBalance(
  organizationId: string,
  asOfDate: string,
): Promise<number> {
  const { data: agg, error } = await supabase.rpc("get_trial_balance_aggregates", {
    p_org_id: organizationId,
    p_as_of_date: asOfDate,
  });
  if (error) throw error;
  const expensePaid = await fetchVoucherExpenseTotal(organizationId, { asOfDate });
  return roundMoney(Number((agg as { cash_balance?: number })?.cash_balance || 0) - expensePaid);
}

/** Add equity plug so operational TB debits equal credits (inventory vs COGS timing). */
function balanceOperationalTrialBalance(entries: TrialBalanceEntry[]): TrialBalanceEntry[] {
  const totals = entries.reduce(
    (acc, e) => ({ debit: acc.debit + e.debit, credit: acc.credit + e.credit }),
    { debit: 0, credit: 0 },
  );
  const diff = roundMoney(totals.debit - totals.credit);
  if (Math.abs(diff) <= 0.01) return entries;

  if (diff > 0) {
    entries.push({
      accountName: "Net Position / Retained Earnings (balancing)",
      accountType: "Equity",
      debit: 0,
      credit: diff,
    });
  } else {
    entries.push({
      accountName: "Net Position / Accumulated Loss (balancing)",
      accountType: "Equity",
      debit: Math.abs(diff),
      credit: 0,
    });
  }
  return entries;
}

// Calculate Trial Balance — operational view (aligned with Customer Ledger snapshot)
export async function calculateTrialBalance(
  organizationId: string,
  asOfDate: string
): Promise<TrialBalanceEntry[]> {
  const entries: TrialBalanceEntry[] = [];

  const [
    { data: agg, error },
    receivables,
    totalExpensesPaid,
    totalSalariesPaid,
    { data: stockValue, error: stockError },
  ] = await Promise.all([
    supabase.rpc("get_trial_balance_aggregates", {
      p_org_id: organizationId,
      p_as_of_date: asOfDate,
    }),
    fetchOrganizationReceivablesSummary(organizationId),
    fetchVoucherExpenseTotal(organizationId, { asOfDate }),
    fetchEmployeeSalaryTotal(organizationId, { asOfDate }),
    supabase.rpc("get_stock_value", { p_org_id: organizationId }),
  ]);

  if (error) throw error;
  if (stockError) throw stockError;

  const aggData = agg as {
    total_creditors?: number;
    total_sales?: number;
    total_sale_returns?: number;
    total_purchase_returns?: number;
    cash_balance?: number;
  };

  const totalCreditors = aggData?.total_creditors || 0;
  const totalSalesRevenue = aggData?.total_sales || 0;
  const totalSaleReturns = aggData?.total_sale_returns || 0;
  const totalPurchaseReturns = aggData?.total_purchase_returns || 0;
  const totalDebtors = receivables.grossReceivableDr;
  const customerCredits = receivables.customerCreditPoolCr;

  const cashBalance = roundMoney(
    Number(aggData?.cash_balance || 0) - totalExpensesPaid,
  );
  const inventory = Number(stockValue) || 0;

  // Sales net_amount already includes discounts, round-off, and other charges.
  pushSignedTrialEntry(entries, "Cash & Bank", "Asset", cashBalance);
  pushSignedTrialEntry(entries, "Accounts Receivable (Debtors)", "Asset", totalDebtors);
  if (inventory > 0) {
    entries.push({
      accountName: "Inventory (Stock)",
      accountType: "Asset",
      debit: roundMoney(inventory),
      credit: 0,
    });
  }
  pushSignedTrialEntry(entries, "Accounts Payable (Creditors)", "Liability", -totalCreditors);
  if (customerCredits > 0) {
    pushSignedTrialEntry(
      entries,
      "Customer Advances / Credits",
      "Liability",
      -customerCredits,
    );
  }

  if (totalSalesRevenue > 0) {
    entries.push({
      accountName: "Sales Revenue (incl. discounts & round-off)",
      accountType: "Revenue",
      debit: 0,
      credit: roundMoney(totalSalesRevenue),
    });
  }

  if (totalSaleReturns > 0) {
    entries.push({
      accountName: "Sales Returns",
      accountType: "Revenue",
      debit: roundMoney(totalSaleReturns),
      credit: 0,
    });
  }

  if (totalPurchaseReturns > 0) {
    entries.push({
      accountName: "Purchase Returns",
      accountType: "Expense",
      debit: 0,
      credit: roundMoney(totalPurchaseReturns),
    });
  }

  // Purchases are reflected in inventory / COGS — not as a separate TB debit (avoids double-count).
  if (totalExpensesPaid > 0) {
    entries.push({
      accountName: "Operating Expenses",
      accountType: "Expense",
      debit: roundMoney(totalExpensesPaid),
      credit: 0,
    });
  }

  if (totalSalariesPaid > 0) {
    entries.push({
      accountName: "Employee Salaries",
      accountType: "Expense",
      debit: roundMoney(totalSalariesPaid),
      credit: 0,
    });
  }

  return balanceOperationalTrialBalance(entries);
}

// Calculate Stock Value at current date — uses server-side RPC
export async function calculateStockValue(organizationId: string): Promise<number> {
  const { data, error } = await supabase.rpc('get_stock_value', { p_org_id: organizationId });
  if (error) {
    console.error("Error fetching stock value:", error);
    return 0;
  }
  return Number(data) || 0;
}

// Calculate Stock Value at a specific date (for opening stock)
export async function calculateStockValueAtDate(
  organizationId: string,
  asOfDate: string,
  transferLines?: { in: TransferValueLine[]; out: TransferValueLine[] },
): Promise<number> {
  // Get current stock value
  const currentStock = await calculateStockValue(organizationId);
  
  // Get all stock movements after the date to calculate what stock was at that point
  
  // Review B23: every query below reads all its rows (the server returns at most 1,000 per
  // request, silently), and a read that fails stops the report instead of counting as zero.

  // Get purchases after the date (value at purchase price)
  const purchasesAfter = await fetchAllRows<{ qty: number | null; pur_price: number | null }>(() =>
    supabase
      .from("purchase_items")
      .select(`
        id, qty, pur_price,
        purchase_bills!inner(bill_date, organization_id, deleted_at)
      `)
      .eq("purchase_bills.organization_id", organizationId)
      .gt("purchase_bills.bill_date", asOfDate)
      .is("purchase_bills.deleted_at", null)
      .is("deleted_at", null)
      .order("id") as never,
  );

  const purchasesValueAfter = purchasesAfter.reduce(
    (sum, p) => sum + ((p.qty || 0) * (p.pur_price || 0)), 0
  );

  // F1 (Batch C1): Split the LATERAL sales/sale_returns joins into (a) parent-id lookup
  // scoped by organization_id + date, then (b) chunked `.in(sale_id, ids)` on the child
  // table. Postgres no longer re-evaluates the parent join per child row.
  const IN_CHUNK = 200; // UUIDs in the URL: 500 (~20 KB) is over the gateway limit

  // sale_date has a time: "after the date" starts when that India day ends (a plain date meant
  // 5:30 am that day, so the day's own sales were counted as after it).
  const saleIdRows = await fetchAllRows<{ id: string }>(() =>
    supabase
      .from("sales")
      .select("id")
      .eq("organization_id", organizationId)
      .gt("sale_date", saleDayEndIso(asOfDate))
      .is("deleted_at", null)
      .order("id"),
  );
  const saleIdList = saleIdRows.map((r) => r.id);

  // Aggregate (variant_id -> quantity) across all sale_items, then price once from product_variants.
  const salesVariantQty = new Map<string, number>();
  const saleItemsAfter = await fetchInIdBatches<{ quantity: number | null; variant_id: string | null }>(saleIdList, (batch) =>
    supabase
      .from("sale_items")
      .select("id, quantity, variant_id")
      .in("sale_id", batch)
      .is("deleted_at", null)
      .order("id"),
  );
  for (const row of saleItemsAfter) {
    if (!row.variant_id) continue;
    salesVariantQty.set(row.variant_id, (salesVariantQty.get(row.variant_id) || 0) + (row.quantity || 0));
  }

  const returnIdRows = await fetchAllRows<{ id: string }>(() =>
    supabase
      .from("sale_returns")
      .select("id")
      .eq("organization_id", organizationId)
      .gt("return_date", asOfDate)
      .is("deleted_at", null)
      .order("id"),
  );
  const returnIdList = returnIdRows.map((r) => r.id);

  const returnsVariantQty = new Map<string, number>();
  const returnItemsAfter = await fetchInIdBatches<{ quantity: number | null; variant_id: string | null }>(returnIdList, (batch) =>
    supabase
      .from("sale_return_items")
      .select("id, quantity, variant_id")
      .in("return_id", batch)
      .is("deleted_at", null)
      .order("id"),
  );
  for (const row of returnItemsAfter) {
    if (!row.variant_id) continue;
    returnsVariantQty.set(row.variant_id, (returnsVariantQty.get(row.variant_id) || 0) + (row.quantity || 0));
  }

  // Price every unique variant once (chunked) instead of joining per-row.
  const uniqueVariantIds = Array.from(
    new Set<string>([...salesVariantQty.keys(), ...returnsVariantQty.keys()]),
  );
  const variantPrice = new Map<string, number>();
  for (let i = 0; i < uniqueVariantIds.length; i += IN_CHUNK) {
    const batch = uniqueVariantIds.slice(i, i + IN_CHUNK);
    const { data: variantRows } = await supabase
      .from("product_variants")
      .select("id, pur_price")
      .eq("organization_id", organizationId)
      .in("id", batch);
    for (const v of (variantRows ?? []) as any[]) {
      variantPrice.set(v.id, Number(v.pur_price) || 0);
    }
  }

  let salesCostAfter = 0;
  for (const [vid, qty] of salesVariantQty) {
    salesCostAfter += qty * (variantPrice.get(vid) || 0);
  }
  let returnsValueAfter = 0;
  for (const [vid, qty] of returnsVariantQty) {
    returnsValueAfter += qty * (variantPrice.get(vid) || 0);
  }
  
  // Get purchase returns after the date (items returned to supplier at cost)
  const purchaseReturnsAfter = await fetchAllRows<{ qty: number | null; pur_price: number | null }>(() =>
    supabase
      .from("purchase_return_items")
      .select(`
        id, qty, pur_price,
        purchase_returns!inner(id, organization_id, return_date, deleted_at)
      `)
      .eq("purchase_returns.organization_id", organizationId)
      .gt("purchase_returns.return_date", asOfDate)
      .is("purchase_returns.deleted_at", null)
      .is("deleted_at", null)
      .order("id") as never,
  );

  const purchaseReturnsValueAfter = purchaseReturnsAfter.reduce(
    (sum, p) => sum + ((p.qty || 0) * (p.pur_price || 0)), 0
  );
  
  // Stock moved to / from the owner's other shop after the date (at cost).
  const transfers = transferLines ?? (await fetchTransferValueLines(organizationId));
  const transferInAfter = sumTransferValue(transfers.in, asOfDate, null);
  const transferOutAfter = sumTransferValue(transfers.out, asOfDate, null);

  // Stock at date = Current stock 
  //                 - Purchases after date (added to stock)
  //                 + Sales after date (sold from stock, at cost)
  //                 - Sale Returns after date (returned to stock, at cost)
  //                 + Purchase Returns after date (returned to supplier)
  //                 - Transfers in after date + Transfers out after date
  const stockAtDate = currentStock 
    - purchasesValueAfter 
    + salesCostAfter 
    - returnsValueAfter 
    + purchaseReturnsValueAfter
    - transferInAfter
    + transferOutAfter;
  
  return Math.max(0, stockAtDate);
}

// Calculate Profit & Loss (Enhanced GST-Compliant)
export async function calculateProfitLoss(
  organizationId: string,
  fromDate: string,
  toDate: string
): Promise<ProfitLossData> {
  const warnings: string[] = [];
  
  // Single RPC replaces 5 separate queries + client-side reduces
  const { data: pnlAgg, error: pnlError } = await supabase.rpc('get_pnl_aggregates', {
    p_org_id: organizationId,
    p_from_date: fromDate,
    p_to_date: toDate,
  });
  if (pnlError) throw pnlError;

  const pnl = pnlAgg as any;
  const grossSales = pnl?.gross_sales || 0;
  const salesReturns = pnl?.sales_returns || 0;
  const netSales = grossSales - salesReturns;
  const purchasesAmount = pnl?.purchases_gross || 0;
  const purchasesGST = pnl?.purchases_gst || 0;
  const purchaseReturnsAmount = pnl?.purchase_returns || 0;

  // COGS SECTION (GST-Exclusive)
  const openingStockDate = format(subDays(new Date(fromDate), 1), "yyyy-MM-dd");
  const transferLines = await fetchTransferValueLines(organizationId);
  const openingStock = await calculateStockValueAtDate(organizationId, openingStockDate, transferLines);
  
  // Closing Stock at period end (not live stock)
  const closingStock = await calculateStockValueAtDate(organizationId, toDate, transferLines);

  // Stock moved between the owner's shops is not a sale or a purchase: it enters COGS like a
  // purchase (received) or a purchase return (sent), so closing stock changes do not show as profit/loss.
  const transfersIn = sumTransferValue(transferLines.in, openingStockDate, toDate);
  const transfersOut = sumTransferValue(transferLines.out, openingStockDate, toDate);
  
  if (closingStock < 0) {
    warnings.push("Warning: Negative closing stock detected. Please verify stock entries.");
  }

  const cogs = Math.max(
    0,
    openingStock + purchasesAmount - purchaseReturnsAmount + transfersIn - transfersOut - closingStock,
  );
  const grossProfit = netSales - cogs;
  const isGrossLoss = grossProfit < 0;

  // Expenses by category via RPC
  const { data: expenseCatData, error: expError } = await supabase.rpc('get_expense_by_category', {
    p_org_id: organizationId,
    p_from_date: fromDate,
    p_to_date: toDate,
  });
  if (expError) throw expError;

  const expensesByCategory: ExpenseCategory[] = ((expenseCatData as any) || []).map((e: any) => ({
    category: e.category,
    amount: Number(e.amount) || 0,
  }));

  const employeeSalaries = await fetchEmployeeSalaryTotal(organizationId, {
    fromDate,
    toDate,
  });

  if (employeeSalaries > 0) {
    expensesByCategory.push({
      category: "Employee Salaries",
      amount: employeeSalaries,
    });
  }

  const totalExpenses =
    expensesByCategory.reduce((sum, e) => sum + e.amount, 0);

  const netProfit = grossProfit - totalExpenses;
  const isNetLoss = netProfit < 0;
  const profitMargin = netSales > 0 ? (netProfit / netSales) * 100 : 0;

  if (netSales === 0 && cogs > 0) {
    warnings.push("No sales recorded for this period, but cost of goods exists.");
  }
  
  if (netSales === 0 && totalExpenses === 0 && cogs === 0) {
    warnings.push("No transactions recorded for this period.");
  }

  const fromFormatted = format(new Date(fromDate), "dd MMM yyyy");
  const toFormatted = format(new Date(toDate), "dd MMM yyyy");
  const periodLabel = `${fromFormatted} to ${toFormatted}`;

  return {
    grossSales,
    salesReturns,
    netSales,
    openingStock,
    purchases: purchasesAmount,
    purchasesGST,
    purchaseReturns: purchaseReturnsAmount,
    transfersIn,
    transfersOut,
    closingStock,
    cogs,
    grossProfit,
    isGrossLoss,
    expensesByCategory,
    employeeSalaries,
    totalExpenses,
    netProfit,
    isNetLoss,
    profitMargin,
    warnings,
    generatedAt: format(new Date(), "dd MMM yyyy, hh:mm a"),
    periodLabel,
  };
}

// Calculate Balance Sheet — operational snapshot (matches trial balance)
export async function calculateBalanceSheet(
  organizationId: string,
  asOfDate: string
): Promise<BalanceSheetData> {
  const [{ data: agg, error }, receivables, cashBank, inventory] = await Promise.all([
    supabase.rpc("get_trial_balance_aggregates", {
      p_org_id: organizationId,
      p_as_of_date: asOfDate,
    }),
    fetchOrganizationReceivablesSummary(organizationId),
    fetchOperationalCashBalance(organizationId, asOfDate),
    calculateStockValue(organizationId),
  ]);
  if (error) throw error;

  const accountsPayable = Math.max(
    0,
    Number((agg as { accounts_payable?: number })?.accounts_payable || 0),
  );
  // AR asset = customers who owe (gross Dr). The credit pool (advances /
  // overpayments) is a liability, not a negative receivable — netting them was
  // what drove this tile to ₹0 (Σ signed balance ≈ 0 for credit-heavy orgs).
  const accountsReceivable = receivables.grossReceivableDr;
  const customerCredits = receivables.customerCreditPoolCr;
  const cash = Math.max(0, cashBank);

  const totalAssets = cash + accountsReceivable + inventory;
  const totalLiabilities = accountsPayable + customerCredits;
  const closingCapital = roundMoney(totalAssets - totalLiabilities);

  return {
    assets: {
      cashBank: cash,
      accountsReceivable,
      inventory,
      totalAssets: roundMoney(totalAssets),
    },
    liabilities: {
      accountsPayable,
      gstPayable: 0,
      customerCredits,
      totalLiabilities,
    },
    equity: {
      openingCapital: 0,
      netProfit: closingCapital,
      closingCapital,
    },
  };
}

// Calculate Net Profit Summary - Income Statement Format
export async function calculateNetProfitSummary(
  organizationId: string,
  fromDate: string,
  toDate: string
): Promise<NetProfitSummary> {
  // Use RPC for simple aggregates (total_sales, returns, expenses, input_gst)
  const { data: npAgg, error: npError } = await supabase.rpc('get_net_profit_aggregates', {
    p_org_id: organizationId,
    p_from_date: fromDate,
    p_to_date: toDate,
  });
  if (npError) throw npError;

  const np = npAgg as any;
  const totalSales = np?.total_sales || 0;
  const salesReturnsTotal = np?.sales_returns || 0;
  const netRevenue = totalSales - salesReturnsTotal;
  const inputGST = np?.input_gst || 0;
  const voucherExpenses = np?.total_expenses || 0;
  const employeeSalaries = await fetchEmployeeSalaryTotal(organizationId, {
    fromDate,
    toDate,
  });
  const totalExpenses = voucherExpenses + employeeSalaries;
  
  // COGS still needs per-item calculation (pur_price × quantity from sale_items)
  // We still need sale IDs to fetch sale_items for COGS
  // Review B23: every bill of the period (not the first 1,000), on India days (a plain end date
  // meant 5:30 am that day), and the same bills as total_sales (not cancelled, not negative).
  const saleIdRows = await fetchAllRows<{ id: string }>(() =>
    supabase
      .from("sales")
      .select("id")
      .eq("organization_id", organizationId)
      .gte("sale_date", saleDayStartIso(fromDate))
      .lte("sale_date", saleDayEndIso(toDate))
      .is("deleted_at", null)
      .eq("is_cancelled", false)
      .gte("net_amount", 0)
      .order("id"),
  );

  const saleIds = saleIdRows.map((s) => s.id);
  
  let cogsFromSaleItems = 0;
  let outputGST = 0;
  
  if (saleIds.length > 0) {
    const saleItems = await fetchAllSaleItems(saleIds);
    
    if (saleItems && saleItems.length > 0) {
      const variantIds = [...new Set(saleItems.map(item => item.variant_id).filter(Boolean))];
      const variants = await fetchVariantsByIds(variantIds, "id, pur_price", organizationId);
      const variantPriceMap = new Map(variants?.map((v: any) => [v.id, v.pur_price || 0]) || []);
      
      saleItems.forEach(item => {
        const qty = item.quantity || 0;
        const purPrice = variantPriceMap.get(item.variant_id) || 0;
        cogsFromSaleItems += qty * purPrice;
        
        const lineTotal = item.line_total || 0;
        const gstPer = item.gst_percent || 0;
        if (gstPer > 0) {
          outputGST += (lineTotal * gstPer) / (100 + gstPer);
        }
      });
    }
  }
  
  // Returned goods go back to stock, so their cost comes off COGS.
  // Same return set as get_net_profit_aggregates.sales_returns (credit_note / exchange).
  const returnIdRows = await fetchAllRows<{ id: string }>(() =>
    supabase
      .from("sale_returns")
      .select("id")
      .eq("organization_id", organizationId)
      .gte("return_date", fromDate)
      .lte("return_date", toDate)
      .in("refund_type", ["credit_note", "exchange"])
      .is("deleted_at", null)
      .order("id"),
  );

  const returnIds = returnIdRows.map((r) => r.id);
  if (returnIds.length > 0) {
    const returnItems = await fetchSaleReturnItemsByIds(returnIds, "return_id, variant_id, quantity");
    const returnVariantIds = [...new Set(returnItems.map((ri: any) => ri.variant_id).filter(Boolean))];
    const returnVariants = await fetchVariantsByIds(returnVariantIds, "id, pur_price", organizationId);
    const returnPriceMap = new Map(returnVariants?.map((v: any) => [v.id, v.pur_price || 0]) || []);
    returnItems.forEach((ri: any) => {
      cogsFromSaleItems -= (Number(ri.quantity) || 0) * (Number(returnPriceMap.get(ri.variant_id)) || 0);
    });
  }

  const grossProfit = netRevenue - cogsFromSaleItems;
  const isGrossLoss = grossProfit < 0;
  const netGSTLiability = outputGST - inputGST;
  const netProfit = grossProfit - totalExpenses; // GST is pass-through, not deducted
  const isNetLoss = netProfit < 0;
  const profitMarginPercent = netRevenue > 0 ? (netProfit / netRevenue) * 100 : 0;
  
  return {
    totalSales,
    salesReturns: salesReturnsTotal,
    netRevenue,
    cogsFromSaleItems,
    grossProfit,
    isGrossLoss,
    outputGST,
    inputGST,
    netGSTLiability,
    totalExpenses,
    netProfit,
    isNetLoss,
    profitMarginPercent,
    periodLabel: `${format(new Date(fromDate), "dd MMM yyyy")} to ${format(new Date(toDate), "dd MMM yyyy")}`,
    generatedAt: format(new Date(), "dd MMM yyyy, hh:mm a"),
  };
}

// Get India Financial Year dates
export function getIndiaFinancialYear(offset: number = 0): { fromDate: string; toDate: string; label: string } {
  const today = new Date();
  let fyStartYear = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  fyStartYear += offset;
  
  const fromDate = format(new Date(fyStartYear, 3, 1), "yyyy-MM-dd"); // April 1
  const toDate = format(new Date(fyStartYear + 1, 2, 31), "yyyy-MM-dd"); // March 31
  const label = `FY ${fyStartYear}-${(fyStartYear + 1).toString().slice(-2)}`;
  
  return { fromDate, toDate, label };
}

/** India FY (Apr–Mar) that contains the given ISO date (yyyy-MM-dd). */
export function getIndiaFinancialYearContainingDate(isoDate: string): { fromDate: string; toDate: string; label: string } {
  const raw = isoDate.length >= 10 ? isoDate.slice(0, 10) : isoDate;
  const d = parseISO(raw);
  if (Number.isNaN(d.getTime())) {
    return getIndiaFinancialYear(0);
  }
  const y = d.getFullYear();
  const m = d.getMonth();
  const fyStartYear = m >= 3 ? y : y - 1;
  const fromDate = format(new Date(fyStartYear, 3, 1), "yyyy-MM-dd");
  const toDate = format(new Date(fyStartYear + 1, 2, 31), "yyyy-MM-dd");
  const label = `FY ${fyStartYear}-${(fyStartYear + 1).toString().slice(-2)}`;
  return { fromDate, toDate, label };
}

// Get quarter dates (calendar quarters - kept for backward compat)
export function getCurrentQuarter(): { fromDate: string; toDate: string; label: string } {
  const today = new Date();
  const quarter = Math.floor(today.getMonth() / 3);
  const quarterStart = new Date(today.getFullYear(), quarter * 3, 1);
  const quarterEnd = new Date(today.getFullYear(), quarter * 3 + 3, 0);
  
  const quarterNames = ["Q1", "Q2", "Q3", "Q4"];
  
  return {
    fromDate: format(quarterStart, "yyyy-MM-dd"),
    toDate: format(quarterEnd, "yyyy-MM-dd"),
    label: `${quarterNames[quarter]} ${today.getFullYear()}`,
  };
}

// Get India FY Quarters (Apr-Jun Q1, Jul-Sep Q2, Oct-Dec Q3, Jan-Mar Q4)
export function getAllIndiaFYQuarters(): Array<{ fromDate: string; toDate: string; label: string; isCurrent: boolean }> {
  const today = new Date();
  const month = today.getMonth();
  const fyYear = month >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  const currentQIdx = month >= 3 && month <= 5 ? 0 : month >= 6 && month <= 8 ? 1 : month >= 9 ? 2 : 3;
  const quarters = [
    { label: `Q1 Apr-Jun ${fyYear}`, from: new Date(fyYear, 3, 1), to: new Date(fyYear, 5, 30) },
    { label: `Q2 Jul-Sep ${fyYear}`, from: new Date(fyYear, 6, 1), to: new Date(fyYear, 8, 30) },
    { label: `Q3 Oct-Dec ${fyYear}`, from: new Date(fyYear, 9, 1), to: new Date(fyYear, 11, 31) },
    { label: `Q4 Jan-Mar ${fyYear + 1}`, from: new Date(fyYear + 1, 0, 1), to: new Date(fyYear + 1, 2, 31) },
  ];
  return quarters.map((q, i) => ({
    fromDate: format(q.from, "yyyy-MM-dd"),
    toDate: format(q.to, "yyyy-MM-dd"),
    label: q.label,
    isCurrent: i === currentQIdx,
  }));
}
