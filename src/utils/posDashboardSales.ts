import { invalidateAndRefetchWithQueryFn } from "@/utils/refetchQueriesWithFn";
import { coalesceRefresh } from "@/utils/coalesceRefresh";
import { format, subMonths } from "date-fns";
import type { QueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { localDayEndUtcIso, localDayStartUtcIso } from "@/lib/localDayBounds";
import {
  buildPosSaleHeaderSearchFilter,
  isPosCustomerNameSearch,
  looksLikeInvoiceSequence,
  rankPosDashboardSearchResults,
  shouldUnionSaleItemsForPosSearch,
} from "@/utils/posDashboardSearch";
import {
  POS_LINE_ITEM_SALE_TYPES,
  buildLineItemSaleSearchArgs,
  fetchLineItemMatchingSaleIds,
} from "@/utils/lineItemSaleSearch";
import {
  fetchSaleReceiptVoucherRowsForInvoices,
  buildSaleReceiptModeAmountMap,
  buildSaleReceiptSplitMap,
  reconcileSaleInvoiceWithSplit,
} from "@/utils/customerBalanceUtils";
import {
  getEffectivePaidAmountForPosDashboard,
  getPosDashboardDisplayOutstanding,
  getPosMixTenderTotal,
  getPosPaymentModeDisplayAmounts,
  getPosSaleOutstandingBalance,
  isHoldLikePosSale,
  isPosSalePaidCompleted,
  type PosDashboardSaleLike,
} from "@/utils/posDashboardSettlement";
import { getSaleReportGrossAmount, getSaleReportNetAmount } from "@/utils/cashierReportUtils";
import { saleBillFigures } from "@/utils/saleBillFigures";
import { withDashboardTimeout } from "@/utils/withDashboardTimeout";
import { fetchSalesHeaderMatchIds, NO_SALE_ID } from "@/utils/salesHeaderSearch";
import { logIfStatementTimeout } from "@/lib/statementTimeoutLog";
import { totalFromShortPage } from "@/utils/dashboardShortPageCount";
import { saleRowsForDcView } from "@/utils/dcSaleShare";
import { filterSalesForDcView, salesSelectForDcView } from "@/utils/dcView";
import { advanceBeyondTender, fetchSalesAdvanceAdjusted } from "@/utils/posApplyAdvance";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

/** Calendar bounds for server queries from period chip + date inputs (fixes persisted single-day monthly). */


export function resolvePosDashboardQueryDates(
  periodFilter: string,
  startDate: string,
  endDate: string,
): { startDate: string; endDate: string } {
  const today = format(new Date(), "yyyy-MM-dd");
  switch (periodFilter) {
    case "daily": {
      const day = startDate || endDate || today;
      return { startDate: day, endDate: day };
    }
    case "monthly": {
      const anchor = endDate || startDate || today;
      const [y, mo, da] = anchor.split("-").map(Number);
      const d = new Date(y, mo - 1, da);
      return {
        startDate: format(new Date(d.getFullYear(), d.getMonth(), 1), "yyyy-MM-dd"),
        endDate: anchor,
      };
    }
    case "quarterly": {
      const anchor = endDate || startDate || today;
      const [y, mo, da] = anchor.split("-").map(Number);
      const d = new Date(y, mo - 1, da);
      const quarterMonth = Math.floor(d.getMonth() / 3) * 3;
      return {
        startDate: format(new Date(d.getFullYear(), quarterMonth, 1), "yyyy-MM-dd"),
        endDate: anchor,
      };
    }
    case "all":
      return { startDate: "", endDate: "" };
    default:
      return { startDate, endDate };
  }
}

/** When All Time has no dates, bound fetch to rolling 12 months (UI label unchanged). */
export function resolvePosDashboardDateRange(startDate: string, endDate: string) {
  if (startDate || endDate) {
    return { startDate, endDate };
  }
  const today = new Date();
  return {
    startDate: format(subMonths(today, 12), "yyyy-MM-dd"),
    endDate: format(today, "yyyy-MM-dd"),
  };
}

/**
 * Receipt voucher crawl window for settlement enrich.
 * Daily / short ranges use a shorter lookback so opening the dashboard after a
 * POS save does not wait on a 12‑month voucher scan.
 */
export function resolvePosDashboardVoucherLookbackFrom(
  startDate: string,
  endDate: string,
): string | null {
  if (!startDate) return null;
  const start = new Date(`${startDate}T12:00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const end = endDate ? new Date(`${endDate}T12:00:00`) : start;
  const spanDays = Math.max(
    0,
    Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)),
  );
  // Daily: 45 days (advances/CN in the same month still settle).
  // ≤31 days: 90 days. Wider ranges keep the historical 12‑month window.
  const lookbackMonths = spanDays <= 1 ? 0 : spanDays <= 31 ? 3 : 12;
  const lookbackDays = spanDays <= 1 ? 45 : 0;
  if (lookbackDays > 0) {
    const from = new Date(start);
    from.setDate(from.getDate() - lookbackDays);
    return format(from, "yyyy-MM-dd");
  }
  return format(subMonths(start, lookbackMonths), "yyyy-MM-dd");
}

/** Minimal sale row used to show a just-saved POS bill before the heavy refetch finishes. */
export type PosDashboardSaleSeed = {
  id: string;
  sale_number?: string | null;
  sale_date?: string | null;
  sale_type?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  gross_amount?: number | null;
  discount_amount?: number | null;
  flat_discount_amount?: number | null;
  flat_discount_percent?: number | null;
  sale_return_adjust?: number | null;
  round_off?: number | null;
  net_amount?: number | null;
  payment_method?: string | null;
  payment_status?: string | null;
  paid_amount?: number | null;
  cash_amount?: number | null;
  card_amount?: number | null;
  upi_amount?: number | null;
  refund_amount?: number | null;
  points_redeemed_amount?: number | null;
  salesman?: string | null;
  notes?: string | null;
  tax_type?: string | null;
  created_at?: string | null;
  created_by?: string | null;
  organization_id?: string | null;
  total_qty?: number | null;
  is_cancelled?: boolean | null;
  status?: string | null;
};

function saleDayInFilterRange(
  saleDay: string,
  startDate: string,
  endDate: string,
): boolean {
  if (!saleDay) return false;
  if (startDate && saleDay < startDate) return false;
  if (endDate && saleDay > endDate) return false;
  return true;
}

/**
 * Prepend a just-saved POS sale into cached dashboard page-1 queries so the
 * last bill is visible immediately when the user opens POS Dashboard.
 */
/**
 * The POS Dashboard bill list's query key. One builder for the dashboard and the save-time seed:
 * the seed read the page from the wrong slot (the "active" filter), so no list page was ever
 * seeded and a new bill waited for the reload (Patel R Choice, Nov 2026).
 */
export type PosDashboardListKeyParts = {
  organizationId: string | undefined;
  search: string;
  period: string;
  startDate: string;
  endDate: string;
  paymentMethod: string;
  paymentStatus: readonly string[];
  saleType: string;
  refund: string;
  creditNote: string;
  user: string;
  salesman: readonly string[];
  cancel: string;
  page: number;
  pageSize: number;
  /** dcViewKeyParts(...) */
  dcParts?: readonly string[];
};

export function buildPosDashboardListKey(p: PosDashboardListKeyParts) {
  return [
    "pos-dashboard-sales",
    p.organizationId,
    p.search,
    p.period,
    p.startDate,
    p.endDate,
    p.paymentMethod,
    p.paymentStatus,
    p.saleType,
    p.refund,
    p.creditNote,
    p.user,
    p.salesman,
    p.cancel,
    p.page,
    p.pageSize,
    ...(p.dcParts ?? []),
  ] as const;
}

/**
 * What the settled (reconciled) rows depend on: each row's id and payment fields. An edited or
 * re-tendered bill keeps its id; with ids alone the settled list kept the old amounts.
 */
export function posReconcileRowsSignature(rows: readonly unknown[] | null | undefined): string {
  if (!rows?.length) return "";
  return rows
    .map((raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      return [
        r.id,
        r.updated_at,
        r.net_amount,
        r.paid_amount,
        r.payment_status,
        r.payment_method,
        r.cash_amount,
        r.card_amount,
        r.upi_amount,
        r.sale_return_adjust,
        r.is_cancelled,
      ]
        .map((v) => (v == null ? "" : String(v)))
        .join(":");
    })
    .join(",");
}

/**
 * The daily POS Dashboard that was showing "today" moves on to the new today (a window kept open
 * past midnight kept asking for yesterday's bills). A day the user picked stays as it is.
 * Returns the day to show, or null to leave the filter alone.
 */
export function posDashboardTodayRollover(p: {
  period: string;
  startDate: string;
  endDate: string;
  /** The "today" this screen last showed. */
  followedToday: string;
  today: string;
}): string | null {
  if (p.period !== "daily") return null;
  if (p.startDate !== p.followedToday || p.endDate !== p.followedToday) return null;
  return p.today !== p.followedToday ? p.today : null;
}

/** A list key with no filter but the date (first page, no search): a new bill of that day belongs on it. */
export function readUnfilteredPosDashboardListKey(
  key: readonly unknown[],
): { startDate: string; endDate: string } | null {
  if (key.length < 16) return null;
  const emptyList = (v: unknown) => Array.isArray(v) && v.length === 0;
  const unfiltered =
    String(key[2] ?? "").trim() === "" &&
    key[6] === "all" &&
    emptyList(key[7]) &&
    key[8] === "all" &&
    key[9] === "all" &&
    key[10] === "all" &&
    key[11] === "all" &&
    emptyList(key[12]) &&
    key[13] === "active" &&
    Number(key[14]) === 1;
  return unfiltered ? { startDate: String(key[4] ?? ""), endDate: String(key[5] ?? "") } : null;
}

export function seedPosDashboardCacheWithSale(
  queryClient: QueryClient,
  organizationId: string,
  sale: PosDashboardSaleSeed,
  /**
   * isNewBill false: the bill was already saved (edited, or a held bill now completed). Its row
   * is replaced where cached and the summary tiles are not bumped as for a new bill; the
   * dashboard refetch gives the exact totals.
   */
  opts: { isNewBill?: boolean } = {},
): void {
  if (!organizationId || !sale?.id) return;
  const isNewBill = opts.isNewBill !== false;

  const saleDay = sale.sale_date
    ? format(new Date(sale.sale_date), "yyyy-MM-dd")
    : format(new Date(), "yyyy-MM-dd");
  // Prefer calendar date from ISO / date-only strings without TZ shift.
  const saleDayLocal = /^\d{4}-\d{2}-\d{2}/.test(String(sale.sale_date || ""))
    ? String(sale.sale_date).slice(0, 10)
    : saleDay;

  const seedRow = {
    ...sale,
    sale_date: sale.sale_date || saleDayLocal,
    is_cancelled: sale.is_cancelled ?? false,
    customers: null,
  };

  const queries = queryClient.getQueryCache().findAll({
    queryKey: ["pos-dashboard-sales", organizationId],
  });

  let seededList = false;
  for (const query of queries) {
    const key = query.queryKey as unknown[];
    if (!Array.isArray(key) || key.length < 3) continue;
    // DC-hidden views: the new bill may be DC, let the refetch decide.
    if (key.includes("dc-hidden")) continue;

    // Summary tile cache — bump counters lightly when date range matches.
    if (key[2] === "summary") {
      if (!isNewBill) continue;
      const startDate = String(key[5] ?? "");
      const endDate = String(key[6] ?? "");
      if (!saleDayInFilterRange(saleDayLocal, startDate, endDate)) continue;
      const stats = query.state.data as
        | {
            totalBills: number;
            totalQty: number;
            totalAmount: number;
            netSale: number;
            completedCount: number;
            completedAmount: number;
            pendingCount: number;
            pendingAmount: number;
            totalCash: number;
            totalCard: number;
            totalUpi: number;
            cashBillCount: number;
            cardBillCount: number;
            upiBillCount: number;
          }
        | undefined;
      if (!stats) continue;
      const net = Number(sale.net_amount || 0);
      const paid = Number(sale.paid_amount || 0);
      const cash = Number(sale.cash_amount || 0);
      const card = Number(sale.card_amount || 0);
      const upi = Number(sale.upi_amount || 0);
      const completed = String(sale.payment_status || "") === "completed";
      queryClient.setQueryData(key, {
        ...stats,
        totalBills: stats.totalBills + 1,
        totalQty: stats.totalQty + Number(sale.total_qty || 0),
        totalAmount: stats.totalAmount + Number(sale.gross_amount || 0),
        netSale: stats.netSale + net,
        completedCount: stats.completedCount + (completed ? 1 : 0),
        completedAmount: stats.completedAmount + (completed ? net : 0),
        pendingCount: stats.pendingCount + (completed ? 0 : 1),
        pendingAmount: stats.pendingAmount + (completed ? 0 : Math.max(0, net - paid)),
        totalCash: stats.totalCash + cash,
        totalCard: stats.totalCard + card,
        totalUpi: stats.totalUpi + upi,
        cashBillCount: stats.cashBillCount + (cash > 0 ? 1 : 0),
        cardBillCount: stats.cardBillCount + (card > 0 ? 1 : 0),
        upiBillCount: stats.upiBillCount + (upi > 0 ? 1 : 0),
      });
      continue;
    }

    // List page key (buildPosDashboardListKey): only the first page with no search or filter.
    const listRange = readUnfilteredPosDashboardListKey(key);
    if (!listRange) continue;
    if (!saleDayInFilterRange(saleDayLocal, listRange.startDate, listRange.endDate)) continue;

    const payload = query.state.data as
      | (PosDashboardSalesPayload & { totalCount: number })
      | undefined;
    if (!payload?.sales) continue;
    const existingIndex = payload.sales.findIndex((row) => row?.id === sale.id);
    if (existingIndex >= 0) {
      // Already listed (an edited bill, or a held bill just completed): show the saved values.
      // Skipping it left the old row, e.g. a completed bill still tagged Hold with its Hold/
      // number, until the deferred refetch ran.
      const existing = payload.sales[existingIndex] as Record<string, unknown>;
      const nextSales = payload.sales.slice();
      nextSales[existingIndex] = {
        ...existing,
        ...seedRow,
        customers: existing.customers ?? null,
      } as (typeof payload.sales)[number];
      queryClient.setQueryData(key, { ...payload, sales: nextSales });
      seededList = true;
      continue;
    }

    queryClient.setQueryData(key, {
      ...payload,
      sales: [seedRow, ...payload.sales],
      totalCount: (payload.totalCount || 0) + 1,
    });
    seededList = true;
  }

  // First visit after save — seed today's default daily page so open isn't empty.
  if (!seededList) {
    const today = format(new Date(), "yyyy-MM-dd");
    if (saleDayLocal === today) {
      const { startDate, endDate } = resolvePosDashboardQueryDates("daily", today, today);
      const defaultKey = buildPosDashboardListKey({
        organizationId,
        search: "",
        period: "daily",
        startDate,
        endDate,
        paymentMethod: "all",
        paymentStatus: [],
        saleType: "all",
        refund: "all",
        creditNote: "all",
        user: "all",
        salesman: [],
        cancel: "active",
        page: 1,
        pageSize: 50,
      });
      queryClient.setQueryData(defaultKey, {
        sales: [seedRow],
        creditNoteUsage: {},
        totalCount: 1,
      });
    }
  }
}

export type PosDashboardCreditNoteUsage = Record<
  string,
  { credit_amount: number; used_amount: number; status: string }
>;

export type PosDashboardSearchMeta = {
  /** True when the line-item search hit the hard result cap. */
  lineItemCapped: boolean;
  /** The cap value used for this search. */
  lineItemCap: number;
  /** Number of distinct sale ids returned by the line-item search. */
  lineItemCount: number;
};

export type PosDashboardSalesPayload = {
  sales: any[];
  creditNoteUsage: PosDashboardCreditNoteUsage;
  searchMeta?: PosDashboardSearchMeta;
};


export type PosDashboardFilters = {
  organizationId: string;
  search: string;
  /** Exact customer when resolved — narrows stats RPC via customer_id index. */
  customerId?: string | null;
  startDate: string;
  endDate: string;
  paymentMethodFilter: string;
  paymentStatusFilter: string[];
  saleTypeFilter: string;
  refundFilter: string;
  creditNoteFilter: string;
  userFilter: string;
  /** Employee names stored on sales.salesman. Empty = every salesman. */
  salesmanFilter?: string[];
  cancelFilter: string;
  /** DC (No GST) hidden: all-DC bills out, DC share of mixed bills out of the totals. */
  hideDc?: boolean;
  /** DC User: only bills with a DC line, only their DC share in the totals. */
  onlyDc?: boolean;
};

export type PosDashboardPageOptions = {
  page: number;
  pageSize: number;
  /** When false, skip receipt settlement for faster first paint (background reconcile). */
  reconcile?: boolean;
};

export type PosDashboardPageResult = PosDashboardSalesPayload & {
  totalCount: number;
  /** Raw DB rows for background receipt reconcile. */
  sourceRows?: any[];
};

function applyQuickPosDisplayFields(sale: any): any {
  if (sale.is_cancelled || sale.payment_status === "cancelled") {
    return { ...sale, payment_status: "cancelled", pos_outstanding: 0 };
  }
  if (isHoldLikePosSale(sale)) {
    return { ...sale };
  }
  const modes = getPosPaymentModeDisplayAmounts(sale);
  return {
    ...sale,
    cash_amount: modes.cash,
    card_amount: modes.card,
    upi_amount: modes.upi,
    pos_outstanding: getPosSaleOutstandingBalance(sale),
  };
}

export type PosDashboardSummaryStats = {
  totalBills: number;
  totalQty: number;
  totalAmount: number;
  totalDiscount: number;
  netSale: number;
  completedCount: number;
  completedAmount: number;
  pendingCount: number;
  pendingAmount: number;
  holdCount: number;
  holdAmount: number;
  refundCount: number;
  refundAmount: number;
  creditNoteCount: number;
  creditNoteAmount: number;
  totalCash: number;
  totalCard: number;
  totalUpi: number;
  totalBalance: number;
  totalSaleReturnAdjust: number;
  totalRoundOff: number;
  cashBillCount: number;
  cardBillCount: number;
  upiBillCount: number;
};

const EMPTY_POS_SUMMARY: PosDashboardSummaryStats = {
  totalBills: 0,
  totalQty: 0,
  totalAmount: 0,
  totalDiscount: 0,
  netSale: 0,
  completedCount: 0,
  completedAmount: 0,
  pendingCount: 0,
  pendingAmount: 0,
  holdCount: 0,
  holdAmount: 0,
  refundCount: 0,
  refundAmount: 0,
  creditNoteCount: 0,
  creditNoteAmount: 0,
  totalCash: 0,
  totalCard: 0,
  totalUpi: 0,
  totalBalance: 0,
  totalSaleReturnAdjust: 0,
  totalRoundOff: 0,
  cashBillCount: 0,
  cardBillCount: 0,
  upiBillCount: 0,
};

export const POS_DASHBOARD_SALES_SELECT =
  "*, customers:customer_id (gst_number)";

const POS_DASHBOARD_STATS_RPC_CACHE_KEY = "ezzy:rpc:get_pos_dashboard_stats";

let posDashboardStatsRpcWarned = false;

function isPosDashboardStatsRpcUnavailable(): boolean {
  try {
    return sessionStorage.getItem(POS_DASHBOARD_STATS_RPC_CACHE_KEY) === "0";
  } catch {
    return false;
  }
}

function markPosDashboardStatsRpcUnavailable(): void {
  try {
    sessionStorage.setItem(POS_DASHBOARD_STATS_RPC_CACHE_KEY, "0");
  } catch {
    // ignore storage failures
  }
}

function isPosDashboardStatsRpcNotFoundError(
  error: { code?: string; message?: string; status?: number; hint?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.status === 404) return true;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const msg = String(error.message || error.hint || "");
  return /get_pos_dashboard_stats/i.test(msg);
}

function warnPosDashboardStatsRpcFallback(reason: string): void {
  if (posDashboardStatsRpcWarned) return;
  posDashboardStatsRpcWarned = true;
  console.warn(
    `[POSDashboard] get_pos_dashboard_stats unavailable (${reason}) — using client summary scan. ` +
      "Apply migration supabase/migrations/20260823120100_pos_dashboard_stats_search_params.sql to remove this fallback.",
  );
}

export type PosDashboardRpcFilters = {
  cancelFilter: string;
  paymentMethodFilter: string;
  paymentStatusFilter: string[];
  saleTypeFilter: string;
  refundFilter: string;
  creditNoteFilter: string;
  userFilter: string;
  salesmanFilter: string[];
  hideDc?: boolean;
};

/** Enough for a shop's salesman list; keeps the PostgREST `.in()` URL small. */
export const POS_SALESMAN_FILTER_CAP = 50;

export function normalizePosSalesmanFilter(names: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of names ?? []) {
    const name = String(raw ?? "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= POS_SALESMAN_FILTER_CAP) break;
  }
  return out;
}

export function posSalesmanFilterActive(names: readonly string[] | null | undefined): boolean {
  return normalizePosSalesmanFilter(names).length > 0;
}

/** Button label for the merged user + salesman filter. */
export function posDashboardPeopleFilterLabel(input: {
  userFilter: string;
  userLabel?: string | null;
  salesmanNames: readonly string[] | null | undefined;
}): string {
  const names = normalizePosSalesmanFilter(input.salesmanNames);
  const userOn = Boolean(input.userFilter) && input.userFilter !== "all" && input.userFilter !== "__pending__";
  const userText = (input.userLabel || "User").trim() || "User";
  if (!userOn && names.length === 0) return "All Users";
  if (userOn && names.length === 0) return userText;
  if (!userOn && names.length === 1) return names[0];
  if (!userOn) return `${names.length} Salesman`;
  if (names.length === 1) return `${userText} · ${names[0]}`;
  return `${userText} · ${names.length} Salesman`;
}

export function buildPosDashboardRpcFilters(filters: PosDashboardFilters): PosDashboardRpcFilters {
  return {
    cancelFilter: filters.cancelFilter,
    paymentMethodFilter: filters.paymentMethodFilter,
    paymentStatusFilter: filters.paymentStatusFilter,
    saleTypeFilter: filters.saleTypeFilter,
    refundFilter: filters.refundFilter,
    creditNoteFilter: filters.creditNoteFilter,
    userFilter: filters.userFilter,
    salesmanFilter: normalizePosSalesmanFilter(filters.salesmanFilter),
    ...(filters.hideDc ? { hideDc: true } : {}),
  };
}

function resolvePosDashboardRpcDates(filters: PosDashboardFilters): {
  from: string | null;
  to: string | null;
} {
  // Only invoice-serial lookups may aggregate outside the selected window.
  if (filters.search.trim() && looksLikeInvoiceSequence(filters.search.trim())) {
    return { from: null, to: null };
  }
  const bounded = resolvePosDashboardDateRange(filters.startDate, filters.endDate);
  return {
    from: localDayStartUtcIso(bounded.startDate),
    to: localDayEndUtcIso(bounded.endDate),
  };
}

function parsePosDashboardStatsRow(
  row: Partial<PosDashboardSummaryStats>,
): PosDashboardSummaryStats {
  return {
    totalBills: Number(row.totalBills ?? 0),
    totalQty: Number(row.totalQty ?? 0),
    totalAmount: Number(row.totalAmount ?? 0),
    totalDiscount: Number(row.totalDiscount ?? 0),
    netSale: Number(row.netSale ?? 0),
    completedCount: Number(row.completedCount ?? 0),
    completedAmount: Number(row.completedAmount ?? 0),
    pendingCount: Number(row.pendingCount ?? 0),
    pendingAmount: Number(row.pendingAmount ?? 0),
    holdCount: Number(row.holdCount ?? 0),
    holdAmount: Number(row.holdAmount ?? 0),
    refundCount: Number(row.refundCount ?? 0),
    refundAmount: Number(row.refundAmount ?? 0),
    creditNoteCount: Number(row.creditNoteCount ?? 0),
    creditNoteAmount: Number(row.creditNoteAmount ?? 0),
    totalCash: Number(row.totalCash ?? 0),
    totalCard: Number(row.totalCard ?? 0),
    totalUpi: Number(row.totalUpi ?? 0),
    totalBalance: Number(row.totalBalance ?? 0),
    totalSaleReturnAdjust: Number(row.totalSaleReturnAdjust ?? 0),
    totalRoundOff: Number(row.totalRoundOff ?? 0),
    cashBillCount: Number(row.cashBillCount ?? 0),
    cardBillCount: Number(row.cardBillCount ?? 0),
    upiBillCount: Number(row.upiBillCount ?? 0),
  };
}

async function fetchPosDashboardSummaryViaRpc(
  client: SupabaseClient,
  filters: PosDashboardFilters,
): Promise<PosDashboardSummaryStats> {
  const { from, to } = resolvePosDashboardRpcDates(filters);
  const { data, error } = await (client as any).rpc("get_pos_dashboard_stats", {
    p_organization_id: filters.organizationId,
    p_date_from: from,
    p_date_to: to,
    p_filters: buildPosDashboardRpcFilters(filters),
    p_search: filters.search.trim() || null,
    p_customer_id: filters.customerId || null,
  });

  if (error) {
    if (isPosDashboardStatsRpcNotFoundError(error)) {
      markPosDashboardStatsRpcUnavailable();
      warnPosDashboardStatsRpcFallback(error.code || String(error.status ?? "404"));
    } else {
      console.warn("get_pos_dashboard_stats RPC failed, using client fallback:", error.message || error);
      logIfStatementTimeout("get_pos_dashboard_stats", filters.organizationId, error);
    }
    throw error;
  }

  if (posSalesmanFilterActive(filters.salesmanFilter)) {
    if (!posDashboardStatsRpcHonorsSalesmanFilter(data)) {
      posStatsRpcSalesmanSupport = "no";
      throw new PosStatsSalesmanUnsupportedError();
    }
    posStatsRpcSalesmanSupport = "yes";
  }

  // Older RPC (DC SQL not run yet) ignores hideDc — total from the row scan instead.
  if (filters.hideDc && (data as { dcHideApplied?: boolean } | null)?.dcHideApplied !== true) {
    throw new PosStatsDcHideUnsupportedError();
  }
  // DC User: the RPC keeps only DC from the 25 Oct SQL on; before it, the row scan does.
  if (filters.onlyDc && (data as { dcOnlyApplied?: boolean } | null)?.dcOnlyApplied !== true) {
    throw new PosStatsDcHideUnsupportedError();
  }

  return parsePosDashboardStatsRow((data || {}) as Partial<PosDashboardSummaryStats>);
}

const POS_DASHBOARD_SUMMARY_SELECT =
  "id, gross_amount, discount_amount, flat_discount_amount, points_redeemed_amount, net_amount, paid_amount, payment_status, payment_method, sale_number, cash_amount, card_amount, upi_amount, refund_amount, credit_note_id, credit_note_amount, sale_return_adjust, round_off, total_qty, is_cancelled";

/** Safer column list when full summary select fails (e.g. migration not yet applied). */
const POS_DASHBOARD_SUMMARY_FALLBACK_SELECT =
  "id, gross_amount, discount_amount, flat_discount_amount, net_amount, paid_amount, payment_status, payment_method, sale_number, cash_amount, card_amount, upi_amount, refund_amount, credit_note_id, credit_note_amount, sale_return_adjust, round_off, total_qty, is_cancelled";

/**
 * PostgREST OR for "this sale has a credit note".
 * `sales.credit_amount` does not exist — match get_pos_dashboard_stats
 * (`credit_note_id` / `credit_note_amount`).
 */
export const POS_DASHBOARD_CREDIT_NOTE_OR =
  "credit_note_id.not.is.null,credit_note_amount.gt.0";

export const POS_DASHBOARD_WITHOUT_CREDIT_NOTE_OR =
  "credit_note_amount.is.null,credit_note_amount.eq.0";

export function posSaleMatchesCreditNoteDashboardFilter(sale: {
  credit_note_id?: string | null;
  credit_note_amount?: number | null;
}): boolean {
  return (
    sale.credit_note_id != null && sale.credit_note_id !== "" ||
    Number(sale.credit_note_amount || 0) > 0
  );
}

function posSearchBypassesDateFilter(search: string): boolean {
  return search.trim().length > 0;
}

function shouldApplyPosUserFilter(userFilter: string): boolean {
  return Boolean(userFilter) && userFilter !== "all" && userFilter !== "__pending__";
}

/** Live get_pos_dashboard_stats ignores unknown JSON keys until the salesman migration is applied. */
let posStatsRpcSalesmanSupport: "unknown" | "yes" | "no" = "unknown";

class PosStatsSalesmanUnsupportedError extends Error {
  constructor() {
    super("POS dashboard stats RPC does not filter salesman");
    this.name = "PosStatsSalesmanUnsupportedError";
  }
}

class PosStatsDcHideUnsupportedError extends Error {
  constructor() {
    super("POS dashboard stats RPC does not hide DC");
    this.name = "PosStatsDcHideUnsupportedError";
  }
}

export function posDashboardStatsRpcHonorsSalesmanFilter(payload: unknown): boolean {
  return Boolean(
    payload &&
      typeof payload === "object" &&
      (payload as { salesmanFilterApplied?: unknown }).salesmanFilterApplied === true,
  );
}

/**
 * Mix + credit POS bills save as payment_status=partial (not completed).
 * Pending / Balance KPI clicks must include both unpaid statuses.
 */
export const POS_DASHBOARD_UNPAID_STATUS_FILTER = ["pending", "partial"] as const;

/**
 * Cash / Card / UPI method chips must include mix (`payment_method=multiple`) rows
 * that actually tendered in that mode — otherwise mix cash/UPI never appears under
 * those filters (only under Mix Payment).
 */
export function buildPosDashboardPaymentMethodOrFilter(
  method: string,
): string | null {
  if (method === "cash") {
    return "payment_method.eq.cash,and(payment_method.eq.multiple,cash_amount.gt.0)";
  }
  if (method === "card") {
    return "payment_method.eq.card,and(payment_method.eq.multiple,card_amount.gt.0)";
  }
  if (method === "upi") {
    return "payment_method.eq.upi,and(payment_method.eq.multiple,upi_amount.gt.0)";
  }
  // Cash on Delivery bills (SQL 234), pending or collected by any mode.
  if (method === "cod") {
    return "is_cod.eq.true";
  }
  return null;
}

/**
 * Method filter is a comma-separated list ("card,upi") so persisted filters and
 * query keys stay plain strings; "all" (or empty) means no method filter.
 */
export function parsePosPaymentMethodFilter(value: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of String(value ?? "").split(",")) {
    const m = raw.trim().toLowerCase();
    if (!m || m === "all" || !/^[a-z_]+$/.test(m) || out.includes(m)) continue;
    out.push(m);
  }
  return out;
}

export function serializePosPaymentMethodFilter(methods: readonly string[]): string {
  const list = parsePosPaymentMethodFilter(methods.join(","));
  return list.length > 0 ? list.join(",") : "all";
}

/** KPI strip: keep Paid/Pending/Cash totals for the date range while the table is filtered. */
export function buildPosDashboardSummaryScopeFilters(
  filters: PosDashboardFilters,
): PosDashboardFilters {
  return {
    ...filters,
    paymentMethodFilter: "all",
    paymentStatusFilter: [],
  };
}

export function applyPosDashboardFilters(query: any, filters: PosDashboardFilters) {
  let q = query
    .eq("organization_id", filters.organizationId)
    .in("sale_type", ["pos", "delivery_challan"])
    .is("deleted_at", null);

  if (filters.cancelFilter === "active") {
    q = q.or("is_cancelled.is.null,is_cancelled.eq.false");
  } else if (filters.cancelFilter === "cancelled") {
    q = q.eq("is_cancelled", true);
  }

  if (shouldApplyPosUserFilter(filters.userFilter)) {
    q = q.eq("created_by", filters.userFilter);
  }

  const salesmanNames = normalizePosSalesmanFilter(filters.salesmanFilter);
  if (salesmanNames.length === 1) {
    q = q.eq("salesman", salesmanNames[0]);
  } else if (salesmanNames.length > 1) {
    q = q.in("salesman", salesmanNames);
  }

  if (filters.customerId) {
    q = q.eq("customer_id", filters.customerId);
  }

  // Bills whose every line is DC (No GST) are left out while DC is hidden; a DC User sees
  // only bills with a DC line.
  q = filterSalesForDcView(q, filters);

  const paymentMethods = parsePosPaymentMethodFilter(filters.paymentMethodFilter);
  if (paymentMethods.length === 1) {
    const methodOr = buildPosDashboardPaymentMethodOrFilter(paymentMethods[0]);
    if (methodOr) {
      q = q.or(methodOr);
    } else {
      q = q.eq("payment_method", paymentMethods[0]);
    }
  } else if (paymentMethods.length > 1) {
    q = q.or(
      paymentMethods
        .map((m) => buildPosDashboardPaymentMethodOrFilter(m) ?? `payment_method.eq.${m}`)
        .join(","),
    );
  }

  if (filters.paymentStatusFilter.length > 0) {
    q = q.in("payment_status", filters.paymentStatusFilter);
  }

  if (filters.saleTypeFilter === "dc") {
    q = q.eq("sale_type", "delivery_challan");
  } else if (filters.saleTypeFilter === "pos") {
    q = q.eq("sale_type", "pos");
  } else if (filters.saleTypeFilter === "cn") {
    q = q.or(POS_DASHBOARD_CREDIT_NOTE_OR);
  }

  if (filters.refundFilter === "with_refund") {
    q = q.gt("refund_amount", 0);
  } else if (filters.refundFilter === "without_refund") {
    q = q.or("refund_amount.is.null,refund_amount.eq.0");
  }

  if (filters.creditNoteFilter === "with_credit_note") {
    q = q.or(POS_DASHBOARD_CREDIT_NOTE_OR);
  } else if (filters.creditNoteFilter === "without_credit_note") {
    q = q.is("credit_note_id", null).or(POS_DASHBOARD_WITHOUT_CREDIT_NOTE_OR);
  }

  if (!posSearchBypassesDateFilter(filters.search)) {
    const bounded = resolvePosDashboardDateRange(filters.startDate, filters.endDate);
    const startIso = localDayStartUtcIso(bounded.startDate);
    const endIso = localDayEndUtcIso(bounded.endDate);
    if (startIso) q = q.gte("sale_date", startIso);
    if (endIso) q = q.lte("sale_date", endIso);
  }

  return q;
}

function buildPosDashboardBaseQuery(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  select: string,
) {
  return applyPosDashboardFilters(client.from("sales").select(salesSelectForDcView(select, filters)), filters)
    .order("sale_date", { ascending: false })
    .order("id", { ascending: false });
}

async function countFilteredPosSales(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  searchResolution: PosSearchResolution | null = null,
): Promise<number> {
  // Phase 4: estimated = exact on small sets, planner on large.
  let query: any = applyPosDashboardFilters(
    client.from("sales").select(salesSelectForDcView("id", filters), { count: "estimated", head: true }),
    filters,
  );
  const resolution =
    searchResolution ?? (await resolvePosSearch(client, filters));
  const largeIds = largeIdRestriction(resolution);
  if (largeIds) {
    return (await fetchFilteredRowsForIds(client, filters, largeIds, "id, sale_date")).length;
  }
  query = applyResolvedPosSearch(query, resolution);
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

/**
 * Line-item (sale_items ILIKE) match — always date-scoped.
 * Header search may still bypass dates (invoice serial lookup); product/barcode
 * union must not scan the org's full sale history per keystroke.
 */
const POS_LINE_ITEM_SEARCH_CAP = 500;

async function fetchPosSaleIdsMatchingLineItems(
  client: SupabaseClient,
  organizationId: string,
  filters: PosDashboardFilters,
  searchStr: string,
  _itemLimit: number,
): Promise<{ saleIds: string[]; meta: PosDashboardSearchMeta }> {
  const bounded = resolvePosDashboardDateRange(filters.startDate, filters.endDate);
  const startIso = localDayStartUtcIso(bounded.startDate);
  const endIso = localDayEndUtcIso(bounded.endDate);

  try {
    return await fetchLineItemMatchingSaleIds(
      client,
      buildLineItemSaleSearchArgs({
        organizationId,
        search: searchStr,
        dateFrom: startIso,
        dateTo: endIso,
        limit: POS_LINE_ITEM_SEARCH_CAP,
        saleTypes: POS_LINE_ITEM_SALE_TYPES,
      }),
    );
  } catch (error) {
    console.error("search_pos_sale_ids RPC failed:", error);
    throw error;
  }
}


/** Resolved once per dashboard fetch so count + page share one sale_items pass. */
type PosSearchResolution = {
  saleTextFilter: string;
  /** When set, restrict the sales query to these ids (header ± line-item union). */
  restrictToIds: string[] | null;
  /** When the search resolves to exactly one customer, filter by the indexed column instead of a long id list. */
  restrictToCustomerId?: string | null;
  /** Metadata about the line-item search, surfaced in the UI for cap warnings. */
  searchMeta?: PosDashboardSearchMeta;
};

/** Hard cap on header matches pulled per search (most recent first). */
const POS_HEADER_SEARCH_CAP = 400;

/**
 * Search resolution is identical for the table page, the row count and the KPI
 * tiles. Cache it briefly so a single keystroke batch resolves once, not 3×.
 */
const posSearchResolutionCache = new Map<
  string,
  { at: number; promise: Promise<PosSearchResolution | null> }
>();
const POS_SEARCH_CACHE_TTL_MS = 15_000;

function posSearchCacheKey(filters: PosDashboardFilters): string {
  return [
    filters.organizationId,
    filters.search.trim().toLowerCase(),
    filters.startDate,
    filters.endDate,
  ].join("|");
}

async function resolvePosSearch(
  client: SupabaseClient,
  filters: PosDashboardFilters,
): Promise<PosSearchResolution | null> {
  if (!filters.search.trim()) return null;
  const key = posSearchCacheKey(filters);
  const now = Date.now();
  const cached = posSearchResolutionCache.get(key);
  if (cached && now - cached.at < POS_SEARCH_CACHE_TTL_MS) {
    return cached.promise;
  }
  const promise = resolvePosSearchUncached(client, filters).catch((err) => {
    posSearchResolutionCache.delete(key);
    throw err;
  });
  posSearchResolutionCache.set(key, { at: now, promise });
  // Keep the cache small — this is a per-tab in-memory map.
  if (posSearchResolutionCache.size > 30) {
    for (const [k, v] of posSearchResolutionCache) {
      if (now - v.at > POS_SEARCH_CACHE_TTL_MS) posSearchResolutionCache.delete(k);
    }
  }
  return promise;
}

async function resolvePosSearchUncached(
  client: SupabaseClient,
  filters: PosDashboardFilters,
): Promise<PosSearchResolution | null> {
  const searchStr = filters.search.trim();
  if (!searchStr) return null;

  const saleTextFilter = buildPosSaleHeaderSearchFilter(searchStr);

  // Every bill whose number / customer / phone matches, through the indexed database search
  // (search_sales_header_ids). The list ignores dates while a search is active, so this asks
  // without dates too: the ids are exactly the bills the text filter would list. Under Row Level
  // Security that text filter cannot use the trigram indexes and reads every bill of the shop
  // (~0.5 s per search on a big shop). null = too many matches / function missing: old path.
  const allHeaderIds = await fetchSalesHeaderMatchIds(client, {
    organizationId: filters.organizationId,
    search: searchStr,
    saleTypes: ["pos", "delivery_challan"],
    withSalesman: false,
  });
  const idsInsteadOfText = (ids: string[]) => (ids.length > 0 ? ids : [NO_SALE_ID]);

  // Name search uses the same header ILIKE as the KPI cards (dates bypassed
  // while a search is active). Do not prefetch a 12-month id list and do not
  // union line items — that list was a different customer's product hit.
  if (isPosCustomerNameSearch(searchStr)) {
    if (allHeaderIds) return { saleTextFilter, restrictToIds: idsInsteadOfText(allHeaderIds) };
    return { saleTextFilter, restrictToIds: null };
  }
  // Invoice-serial lookups must reach old bills, so they stay date-unbounded.
  // Phone and barcode lookups stay inside the selected window (bounded to 12 months
  // for "All Time") so they never scan the org's full history.
  const dateBounded = !looksLikeInvoiceSequence(searchStr);
  const bounded = resolvePosDashboardDateRange(filters.startDate, filters.endDate);
  const startIso = dateBounded ? localDayStartUtcIso(bounded.startDate) : null;
  const endIso = dateBounded ? localDayEndUtcIso(bounded.endDate) : null;

  let headerQuery: any = client
    .from("sales")
    .select("id, sale_number, sale_date, customer_id")
    .eq("organization_id", filters.organizationId)
    .in("sale_type", ["pos", "delivery_challan"])
    .is("deleted_at", null);
  // Known matches: read just those rows by id instead of filtering every bill by text.
  headerQuery = allHeaderIds
    ? headerQuery.in("id", idsInsteadOfText(allHeaderIds))
    : headerQuery.or(saleTextFilter);
  headerQuery = headerQuery.order("sale_date", { ascending: false }).limit(POS_HEADER_SEARCH_CAP);
  if (startIso) headerQuery = headerQuery.gte("sale_date", startIso);
  if (endIso) headerQuery = headerQuery.lte("sale_date", endIso);
  const { data: headerMatches, error: headerError } = await headerQuery;
  if (headerError) throw headerError;

  const headerRows = (headerMatches || []) as {
    id: string;
    sale_number?: string | null;
    sale_date?: string | null;
    customer_id?: string | null;
  }[];
  const rankedHeaders = rankPosDashboardSearchResults(headerRows, searchStr);
  const headerMatchIds = rankedHeaders.map((s) => s.id).filter(Boolean);

  // Customer-wise search: when every hit belongs to one customer, filter on the
  // indexed customer_id instead of shipping a few hundred ids in an IN list.
  const distinctCustomerIds = new Set(
    headerRows.map((r) => r.customer_id).filter((v): v is string => !!v),
  );
  const singleCustomerId =
    distinctCustomerIds.size === 1 &&
    headerRows.every((r) => !!r.customer_id) &&
    !shouldUnionSaleItemsForPosSearch(searchStr)
      ? [...distinctCustomerIds][0]
      : null;
  if (singleCustomerId) {
    return { saleTextFilter, restrictToIds: null, restrictToCustomerId: singleCustomerId };
  }

  // When invoice serial matches exist (e.g. "1029" → POS/26-27/1029), skip line-item union.
  if (headerMatchIds.length > 0 && !shouldUnionSaleItemsForPosSearch(searchStr)) {
    return { saleTextFilter, restrictToIds: headerMatchIds };
  }

  let matchingSaleIds: string[] = [];
  let searchMeta: PosDashboardSearchMeta | undefined;
  if (shouldUnionSaleItemsForPosSearch(searchStr)) {
    const result = await fetchPosSaleIdsMatchingLineItems(
      client,
      filters.organizationId,
      filters,
      searchStr,
      1000,
    );
    matchingSaleIds = result.saleIds;
    searchMeta = result.meta;
  }


  if (matchingSaleIds.length > 0) {
    const allMatchIds = [...new Set([...headerMatchIds, ...matchingSaleIds])];
    return { saleTextFilter, restrictToIds: allMatchIds, searchMeta };
  }

  // No line-item hits — apply the same header text filter the list/count queries already scope
  // (or, when the indexed search answered, the same bills by id).
  if (allHeaderIds) return { saleTextFilter, restrictToIds: idsInsteadOfText(allHeaderIds), searchMeta };
  return { saleTextFilter, restrictToIds: null, searchMeta };
}


/**
 * A product search can match up to ~1,400 bills (400 header + 1,000 line-item hits). Sent as one
 * `id=in.(…)` list that URL is past the gateway limit (~200 ids) and the whole search failed.
 * Above this size the ids are read in batches with the same filters and merged in table order.
 */
export const POS_SEARCH_MAX_IN_IDS = 150;

function largeIdRestriction(resolution: PosSearchResolution | null): string[] | null {
  if (!resolution || resolution.restrictToCustomerId) return null;
  const ids = resolution.restrictToIds;
  return ids && ids.length > POS_SEARCH_MAX_IN_IDS ? ids : null;
}

/** Same order as buildPosDashboardBaseQuery: sale_date desc, then id desc. */
function compareSaleDateDescIdDesc(a: any, b: any): number {
  const da = String(a?.sale_date ?? "");
  const db = String(b?.sale_date ?? "");
  if (da !== db) return da < db ? 1 : -1;
  const ia = String(a?.id ?? "");
  const ib = String(b?.id ?? "");
  return ia === ib ? 0 : ia < ib ? 1 : -1;
}

/** Rows of `ids` that pass the dashboard filters, 150 ids per request, in table order. */
async function fetchFilteredRowsForIds(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  ids: string[],
  select: string,
): Promise<any[]> {
  const hasOrderCols = select.includes("*") || (/\bsale_date\b/.test(select) && /\bid\b/.test(select));
  const needed = hasOrderCols ? select : `id, sale_date, ${select}`;
  const rows = await fetchInIdBatches<any>(
    ids,
    (batch) => buildPosDashboardBaseQuery(client, filters, needed).in("id", batch),
    { size: POS_SEARCH_MAX_IN_IDS },
  );
  return rows.sort(compareSaleDateDescIdDesc);
}

function applyResolvedPosSearch(query: any, resolution: PosSearchResolution | null): any {
  if (!resolution) return query;
  if (resolution.restrictToCustomerId) {
    return query.eq("customer_id", resolution.restrictToCustomerId);
  }
  if (resolution.restrictToIds && resolution.restrictToIds.length > 0) {
    return query.in("id", resolution.restrictToIds);
  }
  return query.or(resolution.saleTextFilter);
}

async function enrichPosSalesWithCreditNotes(
  sales: any[],
): Promise<{ sales: any[]; creditNoteUsage: PosDashboardCreditNoteUsage }> {
  const creditNoteUsage: PosDashboardCreditNoteUsage = {};
  if (sales.length === 0) {
    return { sales, creditNoteUsage };
  }

  const saleIdsForCN = sales.map((s: { id: string }) => s.id);
  const cnBySaleId: Record<string, any> = {};
  for (let i = 0; i < saleIdsForCN.length; i += 500) {
    const batch = saleIdsForCN.slice(i, i + 500);
    if (batch.length === 0) continue;
    const { data: cnData } = await supabase
      .from("credit_notes")
      .select("id, sale_id, credit_amount, used_amount, status")
      .in("sale_id", batch)
      .is("deleted_at", null);
    cnData?.forEach((c: any) => {
      if (c.sale_id) cnBySaleId[c.sale_id] = c;
    });
  }

  const enriched = sales.map((s: any) => {
    const cn = cnBySaleId[s.id];
    if (!cn) return s;
    return {
      ...s,
      credit_note_id: s.credit_note_id || cn.id,
      credit_note_amount: s.credit_note_amount || cn.credit_amount || 0,
    };
  });

  enriched.forEach((s: any) => {
    const cn = cnBySaleId[s.id];
    if (cn) {
      creditNoteUsage[cn.id] = {
        credit_amount: cn.credit_amount || 0,
        used_amount: cn.used_amount || 0,
        status: cn.status,
      };
    }
  });

  const directCnIds = enriched
    .map((s: any) => s.credit_note_id)
    .filter((id: string | null) => id && !creditNoteUsage[id]);
  if (directCnIds.length > 0) {
    const { data: directCN } = await supabase
      .from("credit_notes")
      .select("id, credit_amount, used_amount, status")
      .in("id", directCnIds);
    directCN?.forEach((c: any) => {
      creditNoteUsage[c.id] = {
        credit_amount: c.credit_amount || 0,
        used_amount: c.used_amount || 0,
        status: c.status,
      };
    });
  }

  return { sales: enriched, creditNoteUsage };
}

/**
 * Advance / gift voucher used on each bill, so Paid, Cash and the reprint count it. Best effort.
 * `onlyPaidAboveTender` limits the lookup to bills whose paid_amount is above their tender
 * columns (the only ones an advance can change) for big summary scans.
 */
async function attachPosAdvanceAdjusted(
  client: SupabaseClient,
  organizationId: string,
  sales: any[],
  options?: { onlyPaidAboveTender?: boolean },
): Promise<any[]> {
  if (!organizationId || sales.length === 0) return sales;
  const candidates = options?.onlyPaidAboveTender
    ? sales.filter(
        (s: any) =>
          !isHoldLikePosSale(s) &&
          (Number(s.paid_amount) || 0) > getPosMixTenderTotal(s) + 0.5,
      )
    : sales;
  if (candidates.length === 0) return sales;
  try {
    const bySale = await fetchSalesAdvanceAdjusted(
      client,
      organizationId,
      candidates.map((s: { id: string }) => s.id),
    );
    if (bySale.size === 0) return sales;
    return sales.map((s: any) => {
      const adv = advanceBeyondTender(s, bySale.get(s.id) ?? 0);
      return adv > 0.005 ? { ...s, advance_adjusted: adv } : s;
    });
  } catch {
    return sales;
  }
}

/** Ledger-consistent paid / status / balance (matches Customer Payment + invoice dashboard). */
async function enrichPosSalesWithReceiptSettlement(
  client: SupabaseClient,
  organizationId: string,
  sales: any[],
  options?: { voucherDateFrom?: string | null; voucherDateTo?: string | null },
): Promise<any[]> {
  if (!organizationId || sales.length === 0) return sales;

  // Only rows that can still change need the voucher crawl. Cancelled / hold /
  // already fully-paid bills are skipped so the fan-out stays small on big orgs.
  const needsSettlement = (sale: any): boolean => {
    if (sale.is_cancelled || sale.payment_status === "cancelled" || sale.payment_status === "hold") {
      return false;
    }
    const net = Number(sale.net_amount || 0) - Number(sale.sale_return_adjust || 0);
    const paid = Number(sale.paid_amount || 0);
    return !(sale.payment_status === "completed" && paid + 0.5 >= net);
  };

  const pending = sales.filter(needsSettlement);
  if (pending.length === 0) return sales;

  const invoiceRefs = pending.map((sale) => ({
    id: sale.id,
    sale_number: sale.sale_number,
    customer_id: sale.customer_id,
    net_amount: sale.net_amount,
    sale_return_adjust: sale.sale_return_adjust,
  }));

  // One voucher crawl → both settlement split and Cash/Card/UPI mode maps.
  // Previously these ran in parallel and each re-fetched the same receipt rows (~2× latency).
  const voucherRows = await fetchSaleReceiptVoucherRowsForInvoices(
    client,
    organizationId,
    invoiceRefs,
    {
      voucherDateFrom: options?.voucherDateFrom,
      voucherDateTo: options?.voucherDateTo,
    },
  );
  const splitBySale = buildSaleReceiptSplitMap(invoiceRefs, voucherRows);
  const modeBySale = buildSaleReceiptModeAmountMap(invoiceRefs, voucherRows);

  return sales.map((sale) => {
    if (!needsSettlement(sale)) {
      if (sale.is_cancelled || sale.payment_status === "cancelled" || sale.payment_status === "hold") {
        return sale;
      }
      // Settled rows keep the same at-sale mode capping the KPI strip uses.
      const modes = getPosPaymentModeDisplayAmounts(sale);
      return { ...sale, cash_amount: modes.cash, card_amount: modes.card, upi_amount: modes.upi };
    }
    const rec = reconcileSaleInvoiceWithSplit(sale, splitBySale.get(sale.id) ?? null);
    const enrichedSale = {
      ...sale,
      paid_amount: rec.paid_amount,
      payment_status: rec.payment_status,
      pos_outstanding: rec.outstanding,
    };
    const displayModes = getPosPaymentModeDisplayAmounts(
      enrichedSale,
      modeBySale.get(sale.id) ?? null,
    );
    return {
      ...enrichedSale,
      cash_amount: displayModes.cash,
      card_amount: displayModes.card,
      upi_amount: displayModes.upi,
    };
  });
}

/** Receipt settlement for visible POS rows (call after enrichPosSalesWithCreditNotes). */
export async function reconcilePosDashboardRows(
  client: SupabaseClient,
  organizationId: string,
  sales: any[],
  options?: { voucherDateFrom?: string | null; voucherDateTo?: string | null },
): Promise<any[]> {
  if (sales.length === 0) return [];
  return enrichPosSalesWithReceiptSettlement(client, organizationId, sales, options);
}

export function computePosDashboardSummaryStats(
  rows: PosDashboardSaleLike[],
): PosDashboardSummaryStats {
  if (rows.length === 0) return { ...EMPTY_POS_SUMMARY };

  const nonHoldSales = rows.filter((sale) => !isHoldLikePosSale(sale));
  const holdSales = rows.filter((sale) => isHoldLikePosSale(sale));

  return {
    totalBills: rows.length,
    totalQty: nonHoldSales.reduce(
      (sum, sale) => sum + Number((sale as { total_qty?: number }).total_qty || 0),
      0,
    ),
    totalAmount: nonHoldSales.reduce((sum, sale) => sum + getSaleReportGrossAmount(sale), 0),
    totalDiscount: nonHoldSales.reduce(
      (sum, sale) =>
        sum +
        Number(sale.discount_amount || 0) +
        Number(sale.flat_discount_amount || 0) +
        Number((sale as { points_redeemed_amount?: number }).points_redeemed_amount || 0),
      0,
    ),
    netSale: nonHoldSales.reduce((sum, sale) => sum + saleBillFigures(sale).billAmount, 0),
    completedCount: nonHoldSales.filter((sale) => isPosSalePaidCompleted(sale)).length,
    completedAmount: nonHoldSales
      .filter((sale) => isPosSalePaidCompleted(sale))
      .reduce((sum, sale) => sum + saleBillFigures(sale).billAmount, 0),
    pendingCount: nonHoldSales.filter(
      (sale) => !isPosSalePaidCompleted(sale) && !isHoldLikePosSale(sale),
    ).length,
    pendingAmount: nonHoldSales
      .filter((sale) => !isPosSalePaidCompleted(sale))
      .reduce((sum, sale) => sum + getPosDashboardDisplayOutstanding(sale), 0),
    holdCount: holdSales.length,
    holdAmount: holdSales.reduce((sum, sale) => sum + Number(sale.net_amount || 0), 0),
    refundCount: nonHoldSales.filter((sale) => Number((sale as { refund_amount?: number }).refund_amount || 0) > 0).length,
    refundAmount: nonHoldSales.reduce(
      (sum, sale) => sum + Number((sale as { refund_amount?: number }).refund_amount || 0),
      0,
    ),
    creditNoteCount: nonHoldSales.filter((sale) =>
      posSaleMatchesCreditNoteDashboardFilter(
        sale as { credit_note_id?: string | null; credit_note_amount?: number | null },
      ),
    ).length,
    creditNoteAmount: nonHoldSales.reduce(
      (sum, sale) =>
        sum + Number((sale as { credit_note_amount?: number }).credit_note_amount || 0),
      0,
    ),
    ...(() => {
      let totalCash = 0;
      let totalCard = 0;
      let totalUpi = 0;
      let cashBillCount = 0;
      let cardBillCount = 0;
      let upiBillCount = 0;
      for (const sale of nonHoldSales) {
        const modes = getPosPaymentModeDisplayAmounts(sale);
        totalCash += modes.cash;
        totalCard += modes.card;
        totalUpi += modes.upi;
        if (modes.cash > 0) cashBillCount += 1;
        if (modes.card > 0) cardBillCount += 1;
        if (modes.upi > 0) upiBillCount += 1;
      }
      return { totalCash, totalCard, totalUpi, cashBillCount, cardBillCount, upiBillCount };
    })(),
    totalBalance: nonHoldSales.reduce(
      (sum, sale) => sum + getPosDashboardDisplayOutstanding(sale),
      0,
    ),
    totalSaleReturnAdjust: nonHoldSales.reduce(
      (sum, sale) => sum + Number(sale.sale_return_adjust || 0),
      0,
    ),
    totalRoundOff: nonHoldSales.reduce((sum, sale) => sum + Number(sale.round_off || 0), 0),
  };
}

export async function fetchPosDashboardPage(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  options: PosDashboardPageOptions,
): Promise<PosDashboardPageResult> {
  if (!filters.organizationId) {
    return { sales: [], creditNoteUsage: {}, totalCount: 0 };
  }

  const reconcile = options.reconcile !== false;
  const from = (options.page - 1) * options.pageSize;
  const to = from + options.pageSize - 1;

  // Resolve search once — count + page previously each ran sale_items ILIKE batches.
  const searchResolution = await withDashboardTimeout(
    resolvePosSearch(client, filters),
    "POS dashboard search resolution",
  );

  const fetchPageRows = async () => {
    let query: any = buildPosDashboardBaseQuery(
      client,
      filters,
      POS_DASHBOARD_SALES_SELECT,
    ).range(from, to);
    query = applyResolvedPosSearch(query, searchResolution);
    return query;
  };
  let totalCount: number;
  let dataResult: any;
  const largeIds = largeIdRestriction(searchResolution);
  if (largeIds) {
    // Many matches: order the filtered ids first, then load only this page's rows.
    const ordered = await fetchFilteredRowsForIds(client, filters, largeIds, "id, sale_date");
    totalCount = ordered.length;
    const pageIds = ordered.slice(from, to + 1).map((r) => r.id as string);
    dataResult = {
      data: pageIds.length
        ? await fetchFilteredRowsForIds(client, filters, pageIds, POS_DASHBOARD_SALES_SELECT)
        : [],
      error: null,
    };
  } else if (searchResolution) {
    // Most searches fit on one page: skip the count query unless the page is full.
    dataResult = await fetchPageRows();
    if (dataResult.error) throw dataResult.error;
    totalCount =
      totalFromShortPage(from, dataResult.data?.length ?? 0, options.pageSize) ??
      (await countFilteredPosSales(client, filters, searchResolution));
  } else {
    [totalCount, dataResult] = await Promise.all([
      countFilteredPosSales(client, filters, searchResolution),
      fetchPageRows(),
    ]);
  }
  const { data, error } = dataResult;
  if (error) throw error;

  const pageRows = data || [];
  if (pageRows.length === 0) {
    return { sales: [], creditNoteUsage: {}, totalCount, searchMeta: searchResolution?.searchMeta };
  }

  const enriched = await enrichPosSalesWithCreditNotes(pageRows);
  enriched.sales = await attachPosAdvanceAdjusted(client, filters.organizationId, enriched.sales);
  const bounded = resolvePosDashboardDateRange(filters.startDate, filters.endDate);
  const voucherDateFrom = resolvePosDashboardVoucherLookbackFrom(
    bounded.startDate,
    bounded.endDate,
  );
  const settlementOpts = {
    voucherDateFrom,
    voucherDateTo: bounded.endDate || null,
  };

  if (!reconcile) {
    const quickSales = enriched.sales.map(applyQuickPosDisplayFields);
    const rankedSales = filters.search.trim()
      ? rankPosDashboardSearchResults(quickSales, filters.search)
      : quickSales;
    return {
      sales: rankedSales,
      creditNoteUsage: enriched.creditNoteUsage,
      totalCount,
      sourceRows: enriched.sales,
      searchMeta: searchResolution?.searchMeta,
    };
  }

  const settled = await enrichPosSalesWithReceiptSettlement(
    client,
    filters.organizationId,
    enriched.sales,
    settlementOpts,
  );
  const rankedSales = filters.search.trim()
    ? rankPosDashboardSearchResults(settled, filters.search)
    : settled;
  return {
    sales: rankedSales,
    creditNoteUsage: enriched.creditNoteUsage,
    totalCount,
    searchMeta: searchResolution?.searchMeta,
  };
}


/**
 * Lightweight summary scan — sale columns only.
 * Do NOT receipt-enrich here: mode correction / KPI fallback only need at-sale
 * cash/card/upi capping via getPosPaymentModeDisplayAmounts(sale). Receipt enrich
 * on every summary row was starving the table fetch and leaving the skeleton up.
 */
async function scanPosDashboardSummaryRows(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  select: string,
): Promise<PosDashboardSaleLike[]> {
  const PAGE_SIZE = 1000;
  let offset = 0;
  const allRows: PosDashboardSaleLike[] = [];
  // Resolve once — the previous per-page applyPosSearchToQuery re-ran sale_items ILIKE every 1000 rows.
  const searchResolution = await withDashboardTimeout(

    resolvePosSearch(client, filters),
    "POS dashboard summary search resolution",
  );

  const largeIds = largeIdRestriction(searchResolution);
  if (largeIds) {
    allRows.push(...((await fetchFilteredRowsForIds(client, filters, largeIds, select)) as PosDashboardSaleLike[]));
  }

  while (!largeIds) {

    let query: any = buildPosDashboardBaseQuery(client, filters, select).range(
      offset,
      offset + PAGE_SIZE - 1,
    );
    query = applyResolvedPosSearch(query, searchResolution);
    const { data, error } = await query;
    if (error) throw error;
    if (!data?.length) break;
    allRows.push(...(data as PosDashboardSaleLike[]));
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  // Totals only (never used for payments or prints): take the DC part out of mixed bills,
  // or keep only it for a DC User.
  if (filters.hideDc || filters.onlyDc) {
    return saleRowsForDcView(client, allRows as Array<PosDashboardSaleLike & { id: string }>, filters);
  }
  return allRows;
}

const POS_DASHBOARD_MODE_CORRECT_SELECT =
  "id, gross_amount, discount_amount, flat_discount_amount, points_redeemed_amount, net_amount, paid_amount, payment_status, payment_method, sale_number, cash_amount, card_amount, upi_amount, sale_return_adjust, round_off, is_cancelled";

/**
 * Money actually settled across the filtered range: net sale minus SR adjustment
 * minus what is still outstanding. Used to spot understated mode totals.
 */
function posDashboardSettledPaidTotal(stats: PosDashboardSummaryStats): number {
  return (
    Number(stats.netSale || 0) -
    Number(stats.totalSaleReturnAdjust || 0) -
    Number(stats.totalBalance || 0)
  );
}

/**
 * When mix over-tender inflated cash_amount, RPC SUM(cash_amount) exceeds net sale.
 * The mirror case: money collected later as a receipt voucher (e.g. ₹4,000 cash at the
 * counter + ₹16,900 UPI receipt the same day) never lands in sales.cash/card/upi_amount,
 * so the RPC mode sums fall short of what was actually settled.
 * Either way, recompute mode totals with the same display logic used by table rows.
 */
async function correctPosDashboardModeTotalsIfNeeded(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  rpcStats: PosDashboardSummaryStats,
): Promise<PosDashboardSummaryStats> {
  if (!posDashboardModeTotalsNeedCorrection(rpcStats)) return rpcStats;

  try {
    const rows = await attachPosAdvanceAdjusted(
      client,
      filters.organizationId,
      await scanPosDashboardSummaryRows(client, filters, POS_DASHBOARD_MODE_CORRECT_SELECT),
      { onlyPaidAboveTender: true },
    );
    if (rows.length === 0) return rpcStats;
    const modeStats = computePosDashboardSummaryStats(rows);
    return {
      ...rpcStats,
      totalCash: modeStats.totalCash,
      totalCard: modeStats.totalCard,
      totalUpi: modeStats.totalUpi,
      cashBillCount: modeStats.cashBillCount,
      cardBillCount: modeStats.cardBillCount,
      upiBillCount: modeStats.upiBillCount,
    };
  } catch (err) {
    console.warn("POS dashboard mode-total correction skipped:", err);
    return rpcStats;
  }
}

export function posDashboardModeTotalsNeedCorrection(stats: PosDashboardSummaryStats): boolean {
  const modeSum = stats.totalCash + stats.totalCard + stats.totalUpi;
  if (modeSum > stats.netSale + 1) return true;
  // Understated: receipts collected after the bill are not in the sale tender columns.
  return posDashboardSettledPaidTotal(stats) > modeSum + 1;
}

/** When true, re-scan sales and overlay balance KPIs with table-row settlement math. */
export function shouldRecomputePosDashboardBalanceFromRows(
  filters: PosDashboardFilters,
  rpcStats: PosDashboardSummaryStats,
): boolean {
  if (rpcStats.pendingCount <= 0 || rpcStats.totalBalance <= 0.01) return false;
  if (filters.customerId || filters.search.trim()) return true;
  if (rpcStats.totalBills > 0 && rpcStats.totalBills <= 750) return true;
  return false;
}

/**
 * RPC outstanding can ignore at-sale tender when paid_amount lags (partial POS cash).
 * Recompute balance / pending KPIs with the same helpers as table Balance column.
 */
async function reconcilePosDashboardSummaryBalanceFromScan(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  rpcStats: PosDashboardSummaryStats,
): Promise<PosDashboardSummaryStats> {
  if (!shouldRecomputePosDashboardBalanceFromRows(filters, rpcStats)) {
    return rpcStats;
  }

  try {
    const rows = await attachPosAdvanceAdjusted(
      client,
      filters.organizationId,
      await scanPosDashboardSummaryRows(client, filters, POS_DASHBOARD_MODE_CORRECT_SELECT),
      { onlyPaidAboveTender: true },
    );
    if (rows.length === 0) return rpcStats;

    const balanceStats = computePosDashboardSummaryStats(rows);
    if (
      Math.abs(balanceStats.totalBalance - rpcStats.totalBalance) <= 0.01 &&
      Math.abs(balanceStats.pendingAmount - rpcStats.pendingAmount) <= 0.01 &&
      balanceStats.pendingCount === rpcStats.pendingCount &&
      balanceStats.completedCount === rpcStats.completedCount
    ) {
      return rpcStats;
    }

    return {
      ...rpcStats,
      totalBalance: balanceStats.totalBalance,
      pendingAmount: balanceStats.pendingAmount,
      pendingCount: balanceStats.pendingCount,
      completedCount: balanceStats.completedCount,
      completedAmount: balanceStats.completedAmount,
    };
  } catch (err) {
    console.warn("POS dashboard balance correction skipped:", err);
    return rpcStats;
  }
}

/**
 * Recompute cash/card/UPI totals when mix over-tender inflated RPC mode sums.
 * Call in a background query — can scan the full filtered range.
 */
export async function correctPosDashboardSummaryModeTotals(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  rpcStats: PosDashboardSummaryStats,
): Promise<PosDashboardSummaryStats> {
  return correctPosDashboardModeTotalsIfNeeded(client, filters, rpcStats);
}

export type FetchPosDashboardSummaryOptions = {
  /** When false, return RPC stats immediately (mode correction in background). Default true. */
  correctModeTotals?: boolean;
};

export async function fetchPosDashboardSummary(
  client: SupabaseClient,
  filters: PosDashboardFilters,
  options?: FetchPosDashboardSummaryOptions,
): Promise<PosDashboardSummaryStats> {
  if (!filters.organizationId) return { ...EMPTY_POS_SUMMARY };

  // KPI strip ignores Paid/Pending/method table filters so mix+credit (partial) bills
  // still move Total Bills / Pending / Cash totals while the list stays filtered.
  const summaryFilters = buildPosDashboardSummaryScopeFilters(filters);

  const salesmanActive = posSalesmanFilterActive(summaryFilters.salesmanFilter);
  const skipRpcForSalesman = salesmanActive && posStatsRpcSalesmanSupport === "no";
  if (!isPosDashboardStatsRpcUnavailable() && !skipRpcForSalesman) {
    try {
      const rpcStats = await fetchPosDashboardSummaryViaRpc(client, summaryFilters);
      if (options?.correctModeTotals === false) {
        const balanceOnly = await reconcilePosDashboardSummaryBalanceFromScan(
          client,
          summaryFilters,
          rpcStats,
        );
        return reconcilePosDashboardUnpaidCounts(balanceOnly);
      }
      const modeCorrected = await correctPosDashboardModeTotalsIfNeeded(
        client,
        summaryFilters,
        rpcStats,
      );
      const balanceCorrected = await reconcilePosDashboardSummaryBalanceFromScan(
        client,
        summaryFilters,
        modeCorrected,
      );
      return reconcilePosDashboardUnpaidCounts(balanceCorrected);
    } catch (err) {
      if (
        !(err instanceof PosStatsSalesmanUnsupportedError) &&
        !(err instanceof PosStatsDcHideUnsupportedError) &&
        !isPosDashboardStatsRpcNotFoundError(err as { code?: string; message?: string; status?: number })
      ) {
        console.warn("get_pos_dashboard_stats RPC threw, using client fallback:", err);
      }
    }
  }

  const totalCount = await countFilteredPosSales(client, summaryFilters);
  if (totalCount === 0) return { ...EMPTY_POS_SUMMARY };

  // "*" first — matches the working paginated table fetch; explicit lists can fail if a column is missing in prod.
  const selectAttempts = [
    "*",
    POS_DASHBOARD_SUMMARY_FALLBACK_SELECT,
    POS_DASHBOARD_SUMMARY_SELECT,
  ];
  let lastError: unknown;

  for (const select of selectAttempts) {
    try {
      const allRows = await attachPosAdvanceAdjusted(
        client,
        summaryFilters.organizationId,
        await scanPosDashboardSummaryRows(client, summaryFilters, select),
        { onlyPaidAboveTender: true },
      );
      if (allRows.length > 0) {
        return reconcilePosDashboardUnpaidCounts(computePosDashboardSummaryStats(allRows));
      }
    } catch (err) {
      lastError = err;
      console.warn("POS dashboard summary scan failed:", err);
    }
  }

  if (lastError) throw lastError;
  throw new Error(
    `POS dashboard summary: count is ${totalCount} but no rows were returned from scan`,
  );
}

/** True when summary tiles have real money/count signal (not an empty RPC/shell object). */
export function posDashboardSummaryLooksValid(
  stats: PosDashboardSummaryStats,
  totalCount: number,
): boolean {
  // Summary scope ignores status/method filters, so totalBills can exceed filtered list count.
  if (stats.totalBills < 0) return false;
  if (stats.totalBills === 0) return true;
  return (
    stats.totalBills === totalCount ||
    stats.netSale > 0 ||
    stats.totalAmount > 0 ||
    stats.totalCash > 0 ||
    stats.totalCard > 0 ||
    stats.totalUpi > 0 ||
    stats.completedCount > 0 ||
    stats.pendingCount > 0 ||
    stats.holdCount > 0
  );
}

/**
 * Some RPC builds count only payment_status=pending and omit partial (mix+credit).
 * Derive unpaid bill count from the residual so Pending KPI stays truthful.
 */
export function reconcilePosDashboardUnpaidCounts(
  stats: PosDashboardSummaryStats,
): PosDashboardSummaryStats {
  const unpaidBills = Math.max(
    0,
    stats.totalBills - stats.completedCount - stats.holdCount,
  );
  if (unpaidBills === stats.pendingCount) return stats;
  return { ...stats, pendingCount: unpaidBills };
}

/** Full filtered fetch for export (not used by paginated table). */
export async function fetchPosDashboardExportRows(
  client: SupabaseClient,
  filters: PosDashboardFilters,
): Promise<PosDashboardSalesPayload> {
  if (!filters.organizationId) {
    return { sales: [], creditNoteUsage: {} };
  }

  const PAGE_SIZE = 1000;
  let offset = 0;
  const allSales: any[] = [];
  const searchResolution = await withDashboardTimeout(
    resolvePosSearch(client, filters),
    "POS dashboard export search resolution",
  );

  const largeIds = largeIdRestriction(searchResolution);
  if (largeIds) {
    allSales.push(...(await fetchFilteredRowsForIds(client, filters, largeIds, POS_DASHBOARD_SALES_SELECT)));
  }

  while (!largeIds) {

    let query: any = buildPosDashboardBaseQuery(
      client,
      filters,
      POS_DASHBOARD_SALES_SELECT,
    ).range(offset, offset + PAGE_SIZE - 1);
    query = applyResolvedPosSearch(query, searchResolution);
    const { data, error } = await query;
    if (error) throw error;
    if (!data?.length) break;
    allSales.push(...data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  const enriched = await enrichPosSalesWithCreditNotes(allSales);
  enriched.sales = await attachPosAdvanceAdjusted(client, filters.organizationId, enriched.sales, {
    onlyPaidAboveTender: true,
  });
  return { ...enriched, searchMeta: searchResolution?.searchMeta };
}


export const POS_DASHBOARD_QUERY_KEY = "pos-dashboard-sales" as const;

export type PosDashboardPaymentPatch = {
  paid_amount: number;
  payment_status: string;
  payment_method?: string;
  /** Previous status — used to shift summary Pending → Paid without waiting on refetch. */
  prevPaymentStatus?: string;
  netAmount?: number;
  outstandingCleared?: number;
};

function applyPosDashboardPaymentPatchToRow(
  sale: Record<string, unknown> | null | undefined,
  saleId: string,
  patch: PosDashboardPaymentPatch,
): Record<string, unknown> | null | undefined {
  if (!sale || sale.id !== saleId) return sale;
  const next = {
    ...sale,
    paid_amount: patch.paid_amount,
    payment_status: patch.payment_status,
    ...(patch.payment_method ? { payment_method: patch.payment_method } : {}),
  };
  return {
    ...next,
    pos_outstanding: getPosSaleOutstandingBalance(next as PosDashboardSaleLike),
  };
}

/**
 * Show Paid immediately after Record Payment by patching cached page / reconcile
 * rows (same idea as seedPosDashboardCacheWithSale).
 */
export function patchPosDashboardSalePayment(
  queryClient: QueryClient,
  organizationId: string,
  saleId: string,
  patch: PosDashboardPaymentPatch,
): void {
  if (!organizationId || !saleId) return;

  const queries = queryClient.getQueryCache().findAll({
    queryKey: [POS_DASHBOARD_QUERY_KEY, organizationId],
  });

  for (const query of queries) {
    const key = query.queryKey as unknown[];
    const data = query.state.data;
    if (data == null) continue;

    if (key[2] === "summary") {
      const stats = data as PosDashboardSummaryStats;
      const prev = String(patch.prevPaymentStatus || "");
      const becameCompleted =
        prev !== "completed" && patch.payment_status === "completed";
      if (!becameCompleted) continue;
      const net = Number(patch.netAmount || 0);
      const cleared = Number(patch.outstandingCleared ?? net);
      queryClient.setQueryData(key, {
        ...stats,
        completedCount: stats.completedCount + 1,
        completedAmount: stats.completedAmount + net,
        pendingCount: Math.max(0, stats.pendingCount - 1),
        pendingAmount: Math.max(0, stats.pendingAmount - cleared),
        totalBalance: Math.max(0, stats.totalBalance - cleared),
      });
      continue;
    }

    if (Array.isArray(data)) {
      queryClient.setQueryData(
        key,
        data.map((row) => applyPosDashboardPaymentPatchToRow(row, saleId, patch)),
      );
      continue;
    }

    if (typeof data === "object" && data !== null && "sales" in data) {
      const payload = data as PosDashboardPageResult;
      queryClient.setQueryData(key, {
        ...payload,
        sales: (payload.sales || []).map((row) =>
          applyPosDashboardPaymentPatchToRow(row, saleId, patch),
        ),
        ...(payload.sourceRows
          ? {
              sourceRows: payload.sourceRows.map((row) =>
                applyPosDashboardPaymentPatchToRow(row, saleId, patch),
              ),
            }
          : {}),
      });
    }
  }
}

export interface PosDashboardDeletedSaleFigures {
  qty?: number;
  grossAmount?: number;
  discountAmount?: number;
  netAmount?: number;
  cashAmount?: number;
  cardAmount?: number;
  upiAmount?: number;
  paidAmount?: number;
  saleReturnAdjust?: number;
  paymentStatus?: string;
}

/**
 * Optimistically remove soft-deleted bills from the summary tiles without
 * waiting on the summary refetch (RPC + scans). Mirrors
 * patchPosDashboardSalePayment — delete is the one dashboard mutation with no
 * other optimistic update, so without this the cards visibly lag the table.
 * Status buckets beyond completed/pending are left for the refetch to settle.
 */
export function patchPosDashboardSaleDelete(
  queryClient: QueryClient,
  organizationId: string,
  deletedSales: PosDashboardDeletedSaleFigures[],
): void {
  if (!organizationId || deletedSales.length === 0) return;

  const queries = queryClient.getQueryCache().findAll({
    queryKey: [POS_DASHBOARD_QUERY_KEY, organizationId],
  });

  for (const query of queries) {
    const key = query.queryKey as unknown[];
    if (key[2] !== "summary") continue;
    const stats = query.state.data as PosDashboardSummaryStats | null | undefined;
    if (stats == null) continue;
    const next = { ...stats };
    const dec = (v: number, by: number) => Math.max(0, v - by);
    for (const s of deletedSales) {
      const net = Number(s.netAmount || 0);
      next.totalBills = dec(next.totalBills, 1);
      next.totalQty = dec(next.totalQty, Number(s.qty || 0));
      next.totalAmount = dec(next.totalAmount, Number(s.grossAmount || 0));
      next.totalDiscount = dec(next.totalDiscount, Number(s.discountAmount || 0));
      next.netSale = dec(next.netSale, net);
      next.totalCash = dec(next.totalCash, Number(s.cashAmount || 0));
      next.totalCard = dec(next.totalCard, Number(s.cardAmount || 0));
      next.totalUpi = dec(next.totalUpi, Number(s.upiAmount || 0));
      next.totalSaleReturnAdjust = dec(
        next.totalSaleReturnAdjust,
        Number(s.saleReturnAdjust || 0),
      );
      const outstanding = Math.max(
        0,
        net - Number(s.paidAmount || 0) - Number(s.saleReturnAdjust || 0),
      );
      next.totalBalance = dec(next.totalBalance, outstanding);
      const status = String(s.paymentStatus || "");
      if (status === "completed") {
        next.completedCount = dec(next.completedCount, 1);
        next.completedAmount = dec(next.completedAmount, net);
      } else if (status === "pending") {
        next.pendingCount = dec(next.pendingCount, 1);
        next.pendingAmount = dec(next.pendingAmount, outstanding);
      }
    }
    queryClient.setQueryData(key, next);
  }
}

/** Invalidate table page and summary tiles after a POS dashboard mutation. */
export function invalidatePosDashboardQueries(
  queryClient: QueryClient,
  organizationId?: string,
  options?: { refetchType?: "all" | "active" | "none" },
) {
  const queryKey = organizationId ? [POS_DASHBOARD_QUERY_KEY, organizationId] : [POS_DASHBOARD_QUERY_KEY];
  // Default "all" so inactive tab-cached dashboard queries refresh after POS save.
  const refetchType = options?.refetchType ?? "all";
  if (refetchType === "none") {
    void queryClient.invalidateQueries({ queryKey, refetchType: "none" });
    return;
  }
  // One bill asks for this refresh five or more times within two seconds (the save, the POS
  // page, a window event, two live listeners) and each one restarted the dashboard's fetch
  // chain. The first runs at once; the rest are merged into one run (see coalesceRefresh).
  const scope = organizationId ?? "";
  let pendingByScope = strongestPendingRefetch.get(queryClient);
  if (!pendingByScope) {
    pendingByScope = new Map();
    strongestPendingRefetch.set(queryClient, pendingByScope);
  }
  const pending = pendingByScope;
  // "all" (cached screens too) beats "active" when both were asked inside the window.
  if (refetchType === "all" || !pending.has(scope)) pending.set(scope, refetchType);
  coalesceRefresh(queryClient, `pos-dashboard:${scope}`, () => {
    const type = pending.get(scope) ?? refetchType;
    pending.delete(scope);
    // Only queries a screen has subscribed: a disk-restored one has no queryFn yet.
    invalidateAndRefetchWithQueryFn(queryClient, queryKey, type);
  });
  // Stale at once, even when the refetch itself waits for the end of the window.
  void queryClient.invalidateQueries({ queryKey, refetchType: "none" });
}

const strongestPendingRefetch = new WeakMap<QueryClient, Map<string, "all" | "active">>();

/** @deprecated Use fetchPosDashboardPage for the dashboard table. */
export async function fetchPosDashboardSales(
  organizationId: string,
  startDate: string,
  endDate: string,
): Promise<PosDashboardSalesPayload> {
  return fetchPosDashboardExportRows(supabase, {
    organizationId,
    search: "",
    startDate,
    endDate,
    paymentMethodFilter: "all",
    paymentStatusFilter: [],
    saleTypeFilter: "all",
    refundFilter: "all",
    creditNoteFilter: "all",
    userFilter: "all",
    cancelFilter: "active",
  });
}

export type PosDashboardPointsRedeemed = { amount: number; bills: number };

/**
 * "Points Redeemed" KPI card (shops with CRM points on): ₹ of points used on the bills the
 * dashboard shows (same date / search / user / salesman / cancel filters as the other cards;
 * the Paid/Pending and payment-method table filters are ignored, like the other cards).
 * Reads only bills that used points, so it stays small.
 */
export async function fetchPosDashboardPointsRedeemed(
  client: SupabaseClient,
  filters: PosDashboardFilters,
): Promise<PosDashboardPointsRedeemed> {
  if (!filters.organizationId) return { amount: 0, bills: 0 };
  const scope = buildPosDashboardSummaryScopeFilters(filters);
  const resolution = await resolvePosSearch(client, scope);
  const largeIds = largeIdRestriction(resolution);
  const rows: Array<{ points_redeemed_amount?: number | null }> = [];
  if (largeIds) {
    const found = (await fetchFilteredRowsForIds(client, scope, largeIds, "id, sale_date, points_redeemed_amount")) as Array<{
      points_redeemed_amount?: number | null;
    }>;
    rows.push(...found.filter((r) => (Number(r.points_redeemed_amount) || 0) > 0));
  } else {
    const PAGE_SIZE = 1000;
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query: any = buildPosDashboardBaseQuery(client, scope, "id, points_redeemed_amount")
        .gt("points_redeemed_amount", 0)
        .range(offset, offset + PAGE_SIZE - 1);
      query = applyResolvedPosSearch(query, resolution);
      const { data, error } = await query;
      if (error) throw error;
      if (!data?.length) break;
      rows.push(...data);
      if (data.length < PAGE_SIZE) break;
    }
  }
  const amount = rows.reduce((sum, r) => sum + (Number(r.points_redeemed_amount) || 0), 0);
  return { amount: Math.round(amount * 100) / 100, bills: rows.length };
}
