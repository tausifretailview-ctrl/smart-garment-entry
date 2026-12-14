import { salePaidAtSaleTender } from "@/utils/customerAuditBundle";
import { isPosExchangeRefundPaymentVoucher } from "@/utils/saleSettlement";
import { allocateCnAdjustmentsToSaleReturns } from "@/utils/customerLedgerSaleReturnBalance";

/**
 * Client-side lifetime outstanding (transaction list / audit). For headline UI numbers
 * (Outstanding Dr, Advance available, CN available), use `get_customer_financial_snapshot` via
 * `useCustomerFinancialSnapshot` / `fetchCustomerFinancialSnapshot`.
 * Formula aligned with `reconcile_customer_balance` / `get_customer_true_outstanding` (SQL)
 * and `customerAuditMath` audit components, plus explicit extensions:
 *
 * - `paidAmountDrift` — POS cash/UPI on `sales.paid_amount` without a matching receipt voucher
 * - `pendingStandaloneSaleReturns` — unclaimed sale-return / CN pool (excludes refunded / cash_refund)
 * - `refundedStandaloneSaleReturnCredit` — refunded / cash_refund net − linked SRA (pairs with refund debit)
 *
 * Unused advance (`unusedAdvance`) is returned separately and must NOT reduce `balance`.
 * Applied advance is captured via `totalAdvanceUsed` / receipt credits.
 */

const BALANCE_MISMATCH_TOL = 1;

export type ComputeCustomerOutstandingOptions = {
  /** When true, exclude advance/CN application receipts from receipt credits (CustomerLedger memo rules). */
  ledgerAlignedApplicationReceipts?: boolean;
};

export const isAdvanceApplicationVoucher = (v: {
  voucher_type?: string | null;
  reference_type?: string | null;
  payment_method?: string | null;
  description?: string | null;
}): boolean => {
  if (String(v.voucher_type || "").toLowerCase() !== "receipt") return false;
  const refT = String(v.reference_type || "").toLowerCase();
  // Sale-linked invoice applications, or customer-scoped opening-balance applications.
  if (refT !== "sale" && refT !== "customer") return false;
  const pm = String(v.payment_method || "").toLowerCase();
  if (pm === "advance_adjustment") return true;
  const desc = (v.description || "").toLowerCase().trim();
  return desc.startsWith("adjusted from advance balance");
};

export const isAdvanceApplicationReceiptLedgerAligned = (v: {
  voucher_type?: string | null;
  payment_method?: string | null;
  description?: string | null;
}): boolean => {
  if (String(v.voucher_type || "").toLowerCase() !== "receipt") return false;
  const pm = String(v.payment_method || "").toLowerCase();
  if (pm === "advance_adjustment") return true;
  const desc = (v.description || "").toLowerCase().trim();
  // Kept in sync with public._is_settlement_memo_receipt (SQL) — see
  // supabase/migrations/20260823180000_fix_cn_receipt_double_count_v2_reconcile.sql.
  return (
    desc.includes("adjusted from advance balance") ||
    desc.includes("advance adjusted") ||
    desc.startsWith("advance applied to ")
  );
};

export const isCreditNoteApplicationReceiptLedgerAligned = (v: {
  voucher_type?: string | null;
  payment_method?: string | null;
  description?: string | null;
}): boolean => {
  if (String(v.voucher_type || "").toLowerCase() !== "receipt") return false;
  const pm = String(v.payment_method || "").toLowerCase();
  if (pm === "credit_note_adjustment") return true;
  const desc = (v.description || "").toLowerCase().trim();
  // Kept in sync with public._is_settlement_memo_receipt (SQL) — see
  // supabase/migrations/20260823180000_fix_cn_receipt_double_count_v2_reconcile.sql.
  return (
    desc.includes("credit note adjusted") ||
    desc.includes("cn adjusted") ||
    desc.startsWith("credit note adjusted against invoice") ||
    desc.startsWith("credit note from sale return") ||
    /credit note .*(->|\u2192).*/.test(desc)
  );
};

export const isReceiptMemoApplicationLedgerAligned = (v: {
  voucher_type?: string | null;
  reference_type?: string | null;
  payment_method?: string | null;
  description?: string | null;
}): boolean =>
  isAdvanceApplicationReceiptLedgerAligned(v) || isCreditNoteApplicationReceiptLedgerAligned(v);

export type CustomerBalanceCoreVoucher = {
  voucher_type: string;
  reference_type?: string | null;
  reference_id?: string | null;
  total_amount?: number | null;
  discount_amount?: number | null;
  payment_method?: string | null;
  description?: string | null;
};

export type CustomerBalanceCoreSale = {
  id?: string;
  sale_number?: string | null;
  net_amount?: number | null;
  refund_amount?: number | null;
  sale_return_adjust?: number | null;
  /** Merchandise gross Σ(mrp × qty). Discriminates pre-return (full bill) from post-return net. */
  items_gross?: number | null;
  paid_amount?: number | null;
  cash_amount?: number | null;
  card_amount?: number | null;
  upi_amount?: number | null;
  payment_status?: string | null;
  is_cancelled?: boolean | null;
};

export type CustomerBalanceCoreSaleReturn = {
  id?: string | null;
  net_amount?: number | null;
  credit_status?: string | null;
  linked_sale_id?: string | null;
  credit_available_balance?: number | null;
  refund_type?: string | null;
  return_date?: string | null;
};

export type CustomerBalanceCoreParams = {
  openingBalance: number;
  customerId?: string;
  sales: CustomerBalanceCoreSale[];
  voucherEntries: CustomerBalanceCoreVoucher[];
  customerAdvances: Array<{ amount?: number | null; used_amount?: number | null; manual_used_amount?: number | null }>;
  advanceRefunds: Array<{ refund_amount?: number | null }>;
  adjustmentTotal?: number;
  saleReturns?: CustomerBalanceCoreSaleReturn[];
  /** Customer payment vouchers not present in voucherEntries (e.g. ledger refundsPaidTotal). */
  additionalCustomerPaymentDebits?: number;
  options?: ComputeCustomerOutstandingOptions;
};

/** Component breakdown — matches RPC `reconcile_customer_balance` lines + extensions. */
export type CustomerBalanceCoreComponents = {
  openingBalance: number;
  balanceAdjustment: number;
  totalInvoicedGross: number;
  saleReturnAdjustOnInvoices: number;
  receiptPayments: number;
  creditNoteVouchers: number;
  customerPaymentRefunds: number;
  advancesApplied: number;
  unusedAdvances: number;
  /** POS: sales.paid_amount minus receipt vouchers on the same sale (parity with at-sale cash). */
  paidAmountDrift: number;
  /** Standalone sale_returns with credit_status pending (explicit; not in RPC SUM). */
  pendingStandaloneSaleReturns: number;
  /**
   * Refunded / cash_refund sale-return credit (net − linked SRA). Not CN-available —
   * pairs with `customerPaymentRefunds` so a paid-out return does not leave phantom Dr.
   */
  refundedStandaloneSaleReturnCredit: number;
};

export type CustomerBalanceCoreResult = {
  /** Lifetime Dr (+) / Cr (−) after all components. */
  balance: number;
  openingBalance: number;
  totalInvoicedGross: number;
  totalSaleReturnAdjustOnInvoices: number;
  totalSalesNet: number;
  totalRealPayments: number;
  receiptCredits: number;
  creditNoteCredits: number;
  customerPaymentDebits: number;
  totalAdvanceUsed: number;
  unusedAdvance: number;
  advanceRefundedTotal: number;
  adjustmentTotal: number;
  paidAmountDrift: number;
  pendingStandaloneSaleReturns: number;
  refundedStandaloneSaleReturnCredit: number;
  /** Audit/RPC formula before drift and pending SR (for comparison). */
  auditFormulaOutstanding: number;
  components: CustomerBalanceCoreComponents;
};

const normalizeStatus = (status: unknown) =>
  String(status || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

export function warnCustomerBalanceMismatch(
  label: string,
  legacyBalance: number,
  coreBalance: number,
  extra?: Record<string, unknown>,
): void {
  const diff = Math.abs(legacyBalance - coreBalance);
  if (diff > BALANCE_MISMATCH_TOL) {
    console.warn(
      `[customerBalance] ${label}: legacy vs core differ by ₹${diff.toFixed(2)}`,
      { legacyBalance, coreBalance, ...extra },
    );
  }
}

function voucherCredit(v: { total_amount?: number | null; discount_amount?: number | null }): number {
  return Math.max(0, Number(v.total_amount || 0) + Number(v.discount_amount || 0));
}

/** Bills that count toward the balance (not cancelled / hold). */
export function filterBalanceValidSales(sales: CustomerBalanceCoreSale[]): CustomerBalanceCoreSale[] {
  return filterValidSales(sales);
}

function filterValidSales(sales: CustomerBalanceCoreSale[]): CustomerBalanceCoreSale[] {
  return sales.filter(
    (s) =>
      s.is_cancelled !== true &&
      !["cancelled", "hold"].includes(String(s.payment_status || "").toLowerCase()),
  );
}

/**
 * POS cash parity: `sales.paid_amount` minus receipt voucher totals on the same sale.
 * At-sale cash/UPI is often stored on the sale row without a matching `voucher_entries` receipt
 * (payment may exist only in `customer_ledger_entries`). Subtracting drift aligns balance with POS.
 */
export function computePaidAmountDrift(
  validSales: CustomerBalanceCoreSale[],
  voucherEntries: CustomerBalanceCoreVoucher[],
  options?: { excludeSettlementMemos?: boolean },
): number {
  // Ledger-aligned mode: CN / advance application memos settle the bill through
  // sale_return_adjust / advance, not the at-sale tender, and are not counted as
  // receipts — so they must not cancel POS cash/UPI either (SQL parity: receipts
  // exclude _is_settlement_memo_receipt). E.g. ₹1,500 bill = ₹500 UPI + ₹1,000 CN
  // lost the ₹500. Legacy mode counts memos as receipts, so keeps them here too.
  const excludeMemos = options?.excludeSettlementMemos === true;
  const cashReceiptsBySale = new Map<string, number>();
  const memoReceiptsBySale = new Map<string, number>();
  for (const v of voucherEntries) {
    if (String(v.voucher_type || "").toLowerCase() !== "receipt") continue;
    const refId = v.reference_id;
    if (!refId) continue;
    const target =
      excludeMemos && isReceiptMemoApplicationLedgerAligned(v) ? memoReceiptsBySale : cashReceiptsBySale;
    target.set(refId, (target.get(refId) || 0) + voucherCredit(v));
  }

  let drift = 0;
  for (const s of validSales) {
    if (!s.id) continue;
    const tender = salePaidAtSaleTender(s);
    // Advance-only invoices store settlement in paid_amount but not in cash/card/upi.
    // Memos are excluded from voucherTotals — do not treat advance paid_amount as drift.
    if (tender <= 0.005) continue;
    // Older bills folded the CN / advance application into paid_amount; take it back
    // out so it is not counted twice (once here, once as the applied credit).
    const memo = memoReceiptsBySale.get(s.id) || 0;
    const paid = Math.max(Number(s.paid_amount || 0) - memo, tender);
    if (paid <= 0) continue;
    const voucherSum = cashReceiptsBySale.get(s.id) || 0;
    const gap = paid - voucherSum;
    if (gap > 0) drift += gap;
  }
  return drift;
}

/** Remaining customer-favour credit from one sale return (matches SQL helper). */
export function saleReturnRemainingCreditForBalance(
  sr: {
    net_amount?: number | null;
    credit_available_balance?: number | null;
    linked_sale_id?: string | null;
  },
  linkedSaleReturnAdjust?: number | null,
): number {
  const cabRaw = sr.credit_available_balance;
  if (cabRaw != null && !Number.isNaN(Number(cabRaw))) {
    return Math.max(0, Number(cabRaw));
  }
  const net = Math.max(0, Number(sr.net_amount || 0));
  const linked = String(sr.linked_sale_id || "").trim();
  const absorb = linked ? Math.max(0, Number(linkedSaleReturnAdjust ?? 0)) : 0;
  return Math.max(0, net - absorb);
}

function saleReturnAdjustBySaleId(
  sales?: CustomerBalanceCoreSale[],
): Map<string, number> {
  const saleReturnAdjustById = new Map<string, number>();
  for (const s of sales || []) {
    if (s.id) saleReturnAdjustById.set(s.id, Number(s.sale_return_adjust || 0));
  }
  return saleReturnAdjustById;
}

function linkedSaleReturnAbsorb(
  sr: CustomerBalanceCoreSaleReturn,
  saleReturnAdjustById: Map<string, number>,
): number {
  const linked = String(sr.linked_sale_id || "").trim();
  return linked ? saleReturnAdjustById.get(linked) || 0 : 0;
}

function isRefundedOrCashRefundSaleReturn(sr: CustomerBalanceCoreSaleReturn): boolean {
  const status = normalizeStatus(sr.credit_status);
  if (status === "refunded") return true;
  return String(sr.refund_type || "").toLowerCase() === "cash_refund";
}

/**
 * Unclaimed sale-return / CN pool toward lifetime outstanding (SQL `pending_sale_returns`
 * for non-refunded rows). Includes pending, partially_adjusted, and adjusted remainders
 * (Hanif bhai / ELLA NOOR: adjusted return with ₹3,050 remainder).
 *
 * Refunded / cash_refund rows are excluded here so CN-available stays 0 after payout.
 * Their economic credit is {@link computeRefundedStandaloneSaleReturnCredit}.
 */
export function computePendingStandaloneSaleReturns(
  saleReturns: CustomerBalanceCoreSaleReturn[] | undefined,
  sales?: CustomerBalanceCoreSale[],
): number {
  return computePendingSaleReturnCreditByIndex(saleReturns, sales).reduce((s, v) => s + v, 0);
}

/**
 * Per-return unclaimed credit, same order as `saleReturns` (0 for refunded / used up).
 * Sums to {@link computePendingStandaloneSaleReturns}, so a list of pending credit notes
 * built from it always matches the "Pending CN / return" figure on the balance strip.
 * Pass sales filtered the same way the balance does ({@link filterBalanceValidSales}).
 */
export function computePendingSaleReturnCreditByIndex(
  saleReturns: CustomerBalanceCoreSaleReturn[] | undefined,
  sales?: CustomerBalanceCoreSale[],
): number[] {
  if (!saleReturns?.length) return [];
  const saleReturnAdjustById = saleReturnAdjustBySaleId(sales);
  const usedOnLinkedSale = linkedSaleReturnUseBySrIndex(saleReturns, saleReturnAdjustById);

  const out = saleReturns.map(() => 0);
  for (let i = 0; i < saleReturns.length; i++) {
    const sr = saleReturns[i];
    if (isRefundedOrCashRefundSaleReturn(sr)) continue;

    const absorb = linkedSaleReturnAbsorb(sr, saleReturnAdjustById);
    let remaining = saleReturnRemainingCreditForBalance(sr, absorb);
    // Stale CAB guard (SIYA KAPOOR / ELLA NOOR SR/26-27/39): the linked invoice's
    // S/R adjust already used this return, but credit_available_balance still shows it.
    const cab = sr.credit_available_balance;
    if (String(sr.linked_sale_id || "").trim() && cab != null && !Number.isNaN(Number(cab))) {
      const net = Math.max(0, Number(sr.net_amount || 0));
      remaining = Math.min(remaining, Math.max(0, net - usedOnLinkedSale[i]));
    }
    if (remaining > 0.005) out[i] = remaining;
  }

  return out;
}

/**
 * S/R adjust each linked return has used on its own linked invoice, oldest return first
 * (two returns sharing one invoice SRA split it instead of each claiming all of it).
 * Unlinked returns get 0 — they never draw on another invoice's SRA (Shumama).
 */
function linkedSaleReturnUseBySrIndex(
  saleReturns: CustomerBalanceCoreSaleReturn[],
  saleReturnAdjustById: Map<string, number>,
): number[] {
  const used = saleReturns.map(() => 0);
  const leftBySale = new Map(saleReturnAdjustById);
  const order = saleReturns
    .map((sr, i) => ({ sr, i }))
    .filter(({ sr }) => String(sr.linked_sale_id || "").trim())
    .sort((a, b) =>
      String(a.sr.return_date || "").localeCompare(String(b.sr.return_date || "")) || a.i - b.i,
    );
  for (const { sr, i } of order) {
    const saleId = String(sr.linked_sale_id).trim();
    const left = leftBySale.get(saleId) || 0;
    const take = Math.min(left, Math.max(0, Number(sr.net_amount || 0)));
    used[i] = take;
    leftBySale.set(saleId, left - take);
  }
  return used;
}

/**
 * Refunded / cash_refund sale-return credit for outstanding — `net_amount` minus
 * CN/SRA consumed on **all** invoices this return funded, not only `linked_sale_id`.
 * Ignores `credit_available_balance` (cleared to 0 after payout).
 * FIZA MEMON: paid INV ₹3,250 + SR cash-refunded ₹3,250 + PAY ₹3,250 → ₹0.
 * ALMAS MOTIWALA: SR ₹8,550, SRA ₹4,700+₹1,800, refund ₹2,050 → remaining ₹2,050
 * (not ₹6,750 from last-linked invoice only).
 */
function cnPoolFromSalesReturnAdjust(
  sales?: CustomerBalanceCoreSale[],
): Record<string, number> {
  const cnBySaleId: Record<string, number> = {};
  for (const s of sales || []) {
    if (!s.id) continue;
    const sra = Number(s.sale_return_adjust || 0);
    if (sra > 0.005) cnBySaleId[s.id] = (cnBySaleId[s.id] || 0) + sra;
  }
  return cnBySaleId;
}

function saleReturnConsumedAgainstInvoices(
  sr: CustomerBalanceCoreSaleReturn,
  index: number,
  saleReturnAdjustById: Map<string, number>,
  appliedBySrId: Record<string, { applied: number }>,
): number {
  const key = String(sr.id || `sr-${index}`);
  const absorbed = linkedSaleReturnAbsorb(sr, saleReturnAdjustById);
  const applied = appliedBySrId[key]?.applied || 0;
  return Math.max(absorbed, applied);
}

export function computeRefundedStandaloneSaleReturnCredit(
  saleReturns: CustomerBalanceCoreSaleReturn[] | undefined,
  sales?: CustomerBalanceCoreSale[],
): number {
  if (!saleReturns?.length) return 0;
  const saleReturnAdjustById = saleReturnAdjustBySaleId(sales);
  const allocRows = saleReturns.map((sr, i) => ({
    id: String(sr.id || `sr-${i}`),
    net_amount: sr.net_amount,
    linked_sale_id: sr.linked_sale_id,
  }));
  const appliedBySrId = allocateCnAdjustmentsToSaleReturns(
    allocRows,
    cnPoolFromSalesReturnAdjust(sales),
  );

  let sum = 0;
  for (let i = 0; i < saleReturns.length; i++) {
    const sr = saleReturns[i];
    if (!isRefundedOrCashRefundSaleReturn(sr)) continue;
    const net = Math.max(0, Number(sr.net_amount || 0));
    const consumed = saleReturnConsumedAgainstInvoices(
      sr,
      i,
      saleReturnAdjustById,
      appliedBySrId,
    );
    const remaining = Math.max(0, net - consumed);
    if (remaining > 0.005) sum += remaining;
  }

  return sum;
}

/**
 * Lifetime outstanding — RPC/audit math + documented drift + pending standalone SR.
 */
export function computeCustomerBalanceCore(params: CustomerBalanceCoreParams): CustomerBalanceCoreResult {
  const validSales = filterValidSales(params.sales);
  const adjustmentTotal = Number(params.adjustmentTotal || 0);
  const useLedgerAlignedApps = params.options?.ledgerAlignedApplicationReceipts === true;

  const totalSaleReturnAdjustOnInvoices = validSales.reduce(
    (sum, s) => sum + Number(s.sale_return_adjust || 0),
    0,
  );
  // `gross` (always net + sra below) recovers the full bill for POST-return invoices, where sra was
  // genuinely removed from net. For PRE-return invoices (net is already the full bill, return applied
  // on top: net + sra > items_gross) adding sra over-states the bill — and since the formula always
  // subtracts `totalSaleReturnAdjustOnInvoices`, the return credit would silently cancel out, leaving
  // the customer owing the full bill (ASHIFA HUSSAIN: Rs.6,500 instead of Rs.0). Gate the add-back on
  // items_gross so the return reduces the receivable exactly once. No-op when items_gross is unknown.
  const totalInvoicedGross = validSales.reduce((sum, s) => {
    const net = Number(s.net_amount || 0);
    const sra = Number(s.sale_return_adjust || 0);
    const itemsGross = Number(s.items_gross || 0);
    const preReturnByGross = itemsGross > 0 && sra > 0 && net + sra > itemsGross + 1;
    // CN applied AFTER billing: net_amount still equals the full bill by header
    // (gross - discounts + round_off). A net that is merely lower than the full bill is already
    // reduced by something else (POS credit/advance), so the CN must not be deducted again.
    const headerGross = Number((s as any).gross_amount) || 0;
    const headerDiscounts =
      (Number((s as any).discount_amount) || 0) +
      (Number((s as any).flat_discount_amount) || 0) +
      (Number((s as any).points_redeemed_amount) || 0);
    const headerFullBill = headerGross - headerDiscounts + (Number((s as any).round_off) || 0);
    const fullBillByHeader = sra > 0 && headerGross > 0 && Math.abs(net - headerFullBill) <= 0.5;
    const preReturn = preReturnByGross || fullBillByHeader;
    return sum + net + (preReturn ? 0 : sra);
  }, 0);

  const realReceipts = params.voucherEntries.filter((v) => {
    if (String(v.voucher_type || "").toLowerCase() !== "receipt") return false;
    if (useLedgerAlignedApps) return !isReceiptMemoApplicationLedgerAligned(v);
    return !isAdvanceApplicationVoucher(v);
  });
  const receiptCredits = realReceipts.reduce((sum, v) => sum + voucherCredit(v), 0);

  const creditNoteCredits = params.voucherEntries
    .filter(
      (v) =>
        String(v.voucher_type || "").toLowerCase() === "credit_note" &&
        String(v.reference_type || "").toLowerCase() === "customer",
    )
    .reduce((sum, v) => sum + voucherCredit(v), 0);

  const saleNumbersWithRefundOnBill = new Set(
    validSales
      .filter((s) => (Number(s.refund_amount) || 0) > 0.005)
      .map((s) => String(s.sale_number || "").trim().toLowerCase())
      .filter(Boolean),
  );
  const isPosExchangeRefundDuplicatedOnBill = (v: CustomerBalanceCoreVoucher): boolean => {
    if (!isPosExchangeRefundPaymentVoucher(v)) return false;
    const m = String(v.description || "").match(/^refund paid for pos exchange\s+(.+)$/i);
    return !!m && saleNumbersWithRefundOnBill.has(m[1].trim().toLowerCase());
  };

  const customerPaymentDebits =
    params.voucherEntries
      .filter(
        (v) =>
          String(v.voucher_type || "").toLowerCase() === "payment" &&
          String(v.reference_type || "").toLowerCase() === "customer" &&
          // Skip only when refund_amount on the bill already records this exchange payout.
          // Legacy negative-net bills still count the payment voucher (Velvet class).
          !isPosExchangeRefundDuplicatedOnBill(v),
      )
      .reduce((sum, v) => sum + Math.max(0, Number(v.total_amount) || 0), 0) +
    Math.max(0, Number(params.additionalCustomerPaymentDebits || 0));

  const totalRealPayments = receiptCredits + creditNoteCredits;

  const totalAdvanceReceived = params.customerAdvances.reduce(
    (sum, a) => sum + Number(a.amount || 0),
    0,
  );
  // Advance applied against bills. `manual_used_amount` (Balance Adjustment "advance removed")
  // is part of used_amount but was never applied to a bill, so it stays out of this figure.
  const totalAdvanceUsed = params.customerAdvances.reduce(
    (sum, a) => sum + Math.max(0, Number(a.used_amount || 0) - Number(a.manual_used_amount || 0)),
    0,
  );
  const advanceRefundedTotal = params.advanceRefunds.reduce(
    (sum, r) => sum + Number(r.refund_amount || 0),
    0,
  );
  // Per-booking residual. `used_amount` already absorbs refunds (createAdvanceRefund bumps it),
  // so subtracting advanceRefundedTotal again double-counted and clamped real credit to 0.
  const unusedAdvance = params.customerAdvances.reduce(
    (sum, a) => sum + Math.max(0, Number(a.amount || 0) - Number(a.used_amount || 0)),
    0,
  );

  const openingBalance = Number(params.openingBalance || 0);

  // Outstanding = invoiced − settlements + cash refunds paid to customer.
  // Refunds (payment vouchers to customer) clear credit / pending-CN liability —
  // they must ADD to signed outstanding (legacy computeCustomerOutstanding already
  // did `+ refundsPaidTotal`). Subtracting them double-deepened Cr after refund
  // (Zohra: paid bill + pending SR + cash refund still showed ₹600 Cr).
  // Unused advance is reported separately (unusedAdvance) — not subtracted from balance.
  const auditFormulaOutstanding =
    openingBalance +
    totalInvoicedGross -
    totalSaleReturnAdjustOnInvoices -
    totalRealPayments +
    customerPaymentDebits -
    totalAdvanceUsed +
    adjustmentTotal;

  const paidAmountDrift = computePaidAmountDrift(validSales, params.voucherEntries, {
    excludeSettlementMemos: useLedgerAlignedApps,
  });
  const pendingStandaloneSaleReturns = computePendingStandaloneSaleReturns(
    params.saleReturns,
    validSales,
  );
  const refundedStandaloneSaleReturnCredit = computeRefundedStandaloneSaleReturnCredit(
    params.saleReturns,
    validSales,
  );

  const balance = Math.round(
    auditFormulaOutstanding -
      paidAmountDrift -
      pendingStandaloneSaleReturns -
      refundedStandaloneSaleReturnCredit,
  );

  return {
    balance,
    openingBalance: Math.round(openingBalance),
    totalInvoicedGross: Math.round(totalInvoicedGross),
    totalSaleReturnAdjustOnInvoices: Math.round(totalSaleReturnAdjustOnInvoices),
    totalSalesNet: Math.round(totalInvoicedGross - totalSaleReturnAdjustOnInvoices),
    totalRealPayments: Math.round(totalRealPayments),
    receiptCredits: Math.round(receiptCredits),
    creditNoteCredits: Math.round(creditNoteCredits),
    customerPaymentDebits: Math.round(customerPaymentDebits),
    totalAdvanceUsed: Math.round(totalAdvanceUsed),
    unusedAdvance: Math.round(unusedAdvance),
    advanceRefundedTotal: Math.round(advanceRefundedTotal),
    adjustmentTotal: Math.round(adjustmentTotal),
    paidAmountDrift: Math.round(paidAmountDrift),
    pendingStandaloneSaleReturns: Math.round(pendingStandaloneSaleReturns),
    refundedStandaloneSaleReturnCredit: Math.round(refundedStandaloneSaleReturnCredit),
    auditFormulaOutstanding: Math.round(auditFormulaOutstanding),
    components: {
      openingBalance: Math.round(openingBalance),
      balanceAdjustment: Math.round(adjustmentTotal),
      totalInvoicedGross: Math.round(totalInvoicedGross),
      saleReturnAdjustOnInvoices: Math.round(-totalSaleReturnAdjustOnInvoices),
      receiptPayments: Math.round(-receiptCredits),
      creditNoteVouchers: Math.round(-creditNoteCredits),
      customerPaymentRefunds: Math.round(customerPaymentDebits),
      advancesApplied: Math.round(-totalAdvanceUsed),
      /** Informational only — unused pool is not subtracted from balance (see unusedAdvance). */
      unusedAdvances: 0,
      paidAmountDrift: Math.round(-paidAmountDrift),
      pendingStandaloneSaleReturns: Math.round(-pendingStandaloneSaleReturns),
      refundedStandaloneSaleReturnCredit: Math.round(-refundedStandaloneSaleReturnCredit),
    },
  };
}

/** Org-wide rows grouped per customer for batch outstanding (e.g. payment customer picker). */
export type OrgCustomerBalanceBatch = {
  salesByCustomerId: Map<string, CustomerBalanceCoreSale[]>;
  vouchersByCustomerId: Map<string, CustomerBalanceCoreVoucher[]>;
  advancesByCustomerId: Map<string, Array<{ amount?: number | null; used_amount?: number | null; manual_used_amount?: number | null }>>;
  refundsByCustomerId: Map<string, Array<{ refund_amount?: number | null }>>;
  adjustmentsByCustomerId: Map<string, number>;
  saleReturnsByCustomerId: Map<string, CustomerBalanceCoreSaleReturn[]>;
};

/** Map a voucher to a customer (sale-linked, opening, mistagged customer+sale id). */
export function resolveVoucherCustomerId(
  v: Pick<CustomerBalanceCoreVoucher, "reference_id" | "reference_type">,
  saleIdToCustomerId: Map<string, string>,
  customerIds: Set<string>,
): string | null {
  const refId = v.reference_id == null ? "" : String(v.reference_id).trim();
  if (!refId) return null;
  const saleCustomer = saleIdToCustomerId.get(refId);
  if (saleCustomer) return saleCustomer;
  if (customerIds.has(refId)) return refId;
  return null;
}

export function buildOrgCustomerBalanceBatch(params: {
  sales: Array<CustomerBalanceCoreSale & { id: string; customer_id: string }>;
  vouchers: CustomerBalanceCoreVoucher[];
  advances: Array<{ customer_id: string; amount?: number | null; used_amount?: number | null; manual_used_amount?: number | null }>;
  refunds: Array<{ customer_id: string; refund_amount?: number | null }>;
  adjustments: Array<{ customer_id: string; outstanding_difference?: number | null }>;
  saleReturns: Array<
    CustomerBalanceCoreSaleReturn & { customer_id: string }
  >;
  customerIds: Set<string>;
}): OrgCustomerBalanceBatch {
  const saleIdToCustomerId = new Map<string, string>();
  const salesByCustomerId = new Map<string, CustomerBalanceCoreSale[]>();

  for (const s of params.sales) {
    const cid = s.customer_id;
    if (!cid) continue;
    saleIdToCustomerId.set(s.id, cid);
    const list = salesByCustomerId.get(cid) || [];
    list.push(s);
    salesByCustomerId.set(cid, list);
  }

  const vouchersByCustomerId = new Map<string, CustomerBalanceCoreVoucher[]>();
  for (const v of params.vouchers) {
    const cid = resolveVoucherCustomerId(v, saleIdToCustomerId, params.customerIds);
    if (!cid) continue;
    const list = vouchersByCustomerId.get(cid) || [];
    list.push(v);
    vouchersByCustomerId.set(cid, list);
  }

  const advancesByCustomerId = new Map<
    string,
    Array<{ amount?: number | null; used_amount?: number | null; manual_used_amount?: number | null }>
  >();
  for (const a of params.advances) {
    const list = advancesByCustomerId.get(a.customer_id) || [];
    list.push(a);
    advancesByCustomerId.set(a.customer_id, list);
  }

  const refundsByCustomerId = new Map<string, Array<{ refund_amount?: number | null }>>();
  for (const r of params.refunds) {
    const list = refundsByCustomerId.get(r.customer_id) || [];
    list.push(r);
    refundsByCustomerId.set(r.customer_id, list);
  }

  const adjustmentsByCustomerId = new Map<string, number>();
  for (const a of params.adjustments) {
    adjustmentsByCustomerId.set(
      a.customer_id,
      (adjustmentsByCustomerId.get(a.customer_id) || 0) +
        Number(a.outstanding_difference || 0),
    );
  }

  const saleReturnsByCustomerId = new Map<string, CustomerBalanceCoreSaleReturn[]>();
  for (const sr of params.saleReturns) {
    const list = saleReturnsByCustomerId.get(sr.customer_id) || [];
    list.push(sr);
    saleReturnsByCustomerId.set(sr.customer_id, list);
  }

  return {
    salesByCustomerId,
    vouchersByCustomerId,
    advancesByCustomerId,
    refundsByCustomerId,
    adjustmentsByCustomerId,
    saleReturnsByCustomerId,
  };
}

/**
 * Lifetime outstanding aligned with `get_customer_true_outstanding` / audit formula
 * (excludes paidAmountDrift and pending standalone SR — use `computeCustomerBalanceCore().balance` for ledger snapshot).
 */
export function computeAuditOutstandingFromBatch(
  customerId: string,
  openingBalance: number,
  batch: OrgCustomerBalanceBatch,
): number {
  return computeCustomerBalanceCore({
    openingBalance,
    customerId,
    sales: batch.salesByCustomerId.get(customerId) || [],
    voucherEntries: batch.vouchersByCustomerId.get(customerId) || [],
    customerAdvances: batch.advancesByCustomerId.get(customerId) || [],
    advanceRefunds: batch.refundsByCustomerId.get(customerId) || [],
    adjustmentTotal: batch.adjustmentsByCustomerId.get(customerId) || 0,
    saleReturns: batch.saleReturnsByCustomerId.get(customerId) || [],
  }).auditFormulaOutstanding;
}

/** Sum of RPC-aligned component lines (should match `balance` when inputs match DB). */
export function sumReconcileStyleComponents(c: CustomerBalanceCoreComponents): number {
  return (
    c.openingBalance +
    c.balanceAdjustment +
    c.totalInvoicedGross +
    c.saleReturnAdjustOnInvoices +
    c.receiptPayments +
    c.creditNoteVouchers +
    c.customerPaymentRefunds +
    c.advancesApplied +
    c.unusedAdvances +
    c.paidAmountDrift +
    c.pendingStandaloneSaleReturns +
    c.refundedStandaloneSaleReturnCredit
  );
}

/**
 * Canonical customer account state — single entry for net/gross/advance facets.
 * Prefer this (or {@link computeCustomerBalanceCore}) over re-deriving balances in UI.
 */
export function getCustomerAccountState(
  params: CustomerBalanceCoreParams,
): CustomerBalanceCoreResult & {
  /** Invoice outstanding (Dr): excludes unused advance pool. */
  outstanding: number;
  /** Signed net receivable: > 0 customer owes, < 0 credit on books. Same as balance. */
  netReceivable: number;
  /** Gross outstanding (Dr only): max(0, netReceivable) for a single customer. */
  grossOutstandingDr: number;
  /** Credit pool (Cr only): max(0, −netReceivable) for a single customer. */
  customerCreditPoolCr: number;
  /** Unused advance still on file (separate from outstanding). */
  unusedAdvancePool: number;
  /** Pending standalone sale-return credit not yet applied to invoices. */
  unclaimedSaleReturnCredit: number;
  /** Economic net: outstanding minus unused advance pool. */
  netPosition: number;
} {
  const core = computeCustomerBalanceCore(params);
  const netReceivable = core.balance;
  return {
    ...core,
    outstanding: netReceivable,
    netReceivable,
    grossOutstandingDr: Math.max(0, netReceivable),
    customerCreditPoolCr: Math.max(0, -netReceivable),
    unusedAdvancePool: core.unusedAdvance,
    unclaimedSaleReturnCredit: core.pendingStandaloneSaleReturns,
    netPosition: Math.round(core.balance - core.unusedAdvance),
  };
}
