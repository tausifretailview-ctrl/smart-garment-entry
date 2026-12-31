import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { logIfStatementTimeout } from "@/lib/statementTimeoutLog";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import type { QueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyRecomputedSalePaymentState } from "@/utils/recomputeSalePaymentState";
import { invoiceOutstandingAmount } from "@/utils/recordInvoiceDashboardCashPayment";
import { withDashboardTimeout } from "@/utils/withDashboardTimeout";
import { resolveCnAdjustDateForSale } from "@/utils/customerAuditBundle";
import {
  INVOICE_LINE_ITEM_SALE_TYPES,
  buildLineItemSaleSearchArgs,
  fetchLineItemMatchingSaleIds,
} from "@/utils/lineItemSaleSearch";
import { fetchSalesHeaderMatchIds, saleIdsOrFilter } from "@/utils/salesHeaderSearch";
import {
  SALES_ID_LIST_MAX,
  salesByIdList,
  salesIdListAvailable,
  salesIdListKnownMissing,
} from "@/utils/salesIdListSource";

import {
  fetchSaleReceiptSplitsForInvoices,
  reconcileSaleInvoiceWithSplit,
  maxSupportedPaid,
  shouldPersistReconciledPaid,
  type SaleReceiptVoucherSplit,
} from "@/utils/customerBalanceUtils";
import { fetchItemsGrossBySaleId } from "@/utils/fetchItemsGrossBySaleId";
import {
  derivePaidAndStatus,
  warnSettlementPathMismatch,
} from "@/utils/saleSettlement";
import { partyDebtorNetFromRpcRow } from "@/utils/customerAccountFacets";
import { totalFromShortPage } from "@/utils/dashboardShortPageCount";
import { invalidateAndRefetchWithQueryFn } from "@/utils/refetchQueriesWithFn";
import { saleRowsForDcView } from "@/utils/dcSaleShare";
import { filterSalesForDcView, salesSelectForDcView } from "@/utils/dcView";

export const INVOICE_DASHBOARD_SALES_SELECT =
  "id, sale_number, sale_date, customer_id, customer_name, customer_phone, customer_email, customer_address, gross_amount, discount_amount, flat_discount_amount, flat_discount_percent, other_charges, round_off, net_amount, paid_amount, payment_method, payment_status, delivery_status, salesman, packed_by:b2b_details->>packed_by, notes, total_qty, created_at, updated_at, created_by, irn, ack_no, einvoice_status, einvoice_error, einvoice_qr_code, sale_return_adjust, credit_applied, due_date, shipping_address, sale_type, tax_type, is_cancelled, cancelled_at, cancelled_reason, shop_name, customers:customer_id (gst_number)";

/**
 * Lighter select for paginated dashboard table (faster first paint).
 * Keeps the short e-invoice fields (irn, ack_no, ack_date, einvoice_status) so the row shows the
 * green e-invoice tick and Download / Cancel IRN; the long einvoice_qr_code is fetched on download.
 */
export const INVOICE_DASHBOARD_LIST_SELECT =
  "id, sale_number, sale_date, customer_id, customer_name, customer_phone, gross_amount, discount_amount, flat_discount_amount, net_amount, paid_amount, payment_method, payment_status, delivery_status, salesman, packed_by:b2b_details->>packed_by, total_qty, sale_return_adjust, credit_applied, is_cancelled, shop_name, sale_type, tax_type, created_at, created_by, irn, ack_no, ack_date, einvoice_status, customers:customer_id (gst_number)";

export type InvoiceDashboardSaleDateFilter = {
  start: string | null;
  end: string | null;
};

export type InvoiceDashboardFilters = {
  organizationId: string;
  debouncedSearch: string;
  /** When resolved (e.g. picker), narrows stats RPC via customer_id index. */
  customerId?: string | null;
  deliveryFilter: string;
  paymentStatusFilter: string[];
  shopFilter: string;
  userFilter: string;
  saleDateFilter: InvoiceDashboardSaleDateFilter;
  /** Calendar YYYY-MM-DD bounds for receipt voucher_date scoping (cloud usage). */
  voucherDateFrom: string | null;
  voucherDateTo: string | null;
  /** DC (No GST) hidden: all-DC bills out of the list, DC share of mixed bills out of the tiles. */
  hideDc?: boolean;
  /** DC User: only bills with a DC line in the list, only their DC share in the tiles. */
  onlyDc?: boolean;
  /** "COD to collect" bar: only Cash on Delivery bills (sales.is_cod, SQL 234). */
  codOnly?: boolean;
};

export type InvoiceDashboardStats = {
  totalInvoices: number;
  totalAmount: number;
  totalDiscount: number;
  totalQty: number;
  pendingAmount: number;
  deliveredCount: number;
  deliveredAmount: number;
  undeliveredCount: number;
  undeliveredAmount: number;
};

export type InvoiceDashboardSearchMeta = {
  /** True when the line-item search hit the hard result cap. */
  lineItemCapped: boolean;
  /** The cap value used for this search. */
  lineItemCap: number;
  /** Number of distinct sale ids returned by the line-item search. */
  lineItemCount: number;
};

export type InvoiceDashboardUnifiedResult = {
  invoices: any[];
  stats: InvoiceDashboardStats;
  totalCount: number;
  searchMeta?: InvoiceDashboardSearchMeta;
};


export type InvoiceDashboardRpcFilters = {
  search: string;
  deliveryFilter: string;
  shopFilter: string;
  userFilter: string;
  voucherDateFrom: string | null;
  voucherDateTo: string | null;
  paymentStatusFilter: string[];
};

export function buildInvoiceDashboardRpcFilters(
  filters: InvoiceDashboardFilters,
): InvoiceDashboardRpcFilters {
  return {
    search: filters.debouncedSearch.trim(),
    deliveryFilter: filters.deliveryFilter,
    shopFilter: filters.shopFilter,
    userFilter: filters.userFilter,
    voucherDateFrom: filters.voucherDateFrom,
    voucherDateTo: filters.voucherDateTo,
    paymentStatusFilter: filters.paymentStatusFilter,
  };
}

export const EMPTY_INVOICE_DASHBOARD_STATS: InvoiceDashboardStats = {
  totalInvoices: 0,
  totalAmount: 0,
  totalDiscount: 0,
  totalQty: 0,
  pendingAmount: 0,
  deliveredCount: 0,
  deliveredAmount: 0,
  undeliveredCount: 0,
  undeliveredAmount: 0,
};

export function shouldUnionSaleItemsForInvoiceSearch(searchStr: string): boolean {
  const t = searchStr.trim();
  if (!t) return false;
  if (/^\d+$/.test(t)) return t.length >= 8;
  return /[A-Za-z]/.test(t) && t.length >= 4;
}

function shouldApplyInvoiceUserFilter(userFilter: string): boolean {
  return Boolean(userFilter) && userFilter !== "all" && userFilter !== "__pending__";
}

function applyQuickInvoiceDisplayFields(inv: any): any {
  const isInvCancelled = inv.is_cancelled === true || inv.payment_status === "cancelled";
  if (isInvCancelled) {
    return { ...inv, payment_status: "cancelled" as const, outstanding: 0 };
  }
  if (inv.payment_status === "hold") {
    return { ...inv };
  }
  const outstanding = invoiceOutstandingAmount(inv);
  return { ...inv, outstanding };
}

function applyPaymentStatusFilterToSalesQuery(query: any, paymentStatusFilter: string[]) {
  if (paymentStatusFilter.length === 0) return query;
  const hasCancelled = paymentStatusFilter.includes("cancelled");
  const rest = paymentStatusFilter.filter((s) => s !== "cancelled");
  if (hasCancelled && rest.length === 0) {
    return query.or("payment_status.eq.cancelled,is_cancelled.eq.true");
  }
  if (hasCancelled && rest.length > 0) {
    const inList = rest.join(",");
    return query.or(
      `and(payment_status.in.(${inList}),is_cancelled.eq.false),is_cancelled.eq.true,payment_status.eq.cancelled`,
    );
  }
  return query.in("payment_status", rest).eq("is_cancelled", false);
}

const INVOICE_LINE_ITEM_SEARCH_CAP = 1000;

/** Line-item search scoped to this org's invoice sales in the active date range. */
async function fetchSaleIdsMatchingLineItems(
  client: SupabaseClient,
  organizationId: string,
  saleDateFilter: InvoiceDashboardSaleDateFilter,
  searchStr: string,
  itemLimit: number,
): Promise<{ saleIds: string[]; meta: InvoiceDashboardSearchMeta }> {
  const term = searchStr.trim();
  if (!term) {
    return {
      saleIds: [],
      meta: { lineItemCapped: false, lineItemCap: itemLimit, lineItemCount: 0 },
    };
  }
  return fetchLineItemMatchingSaleIds(
    client,
    buildLineItemSaleSearchArgs({
      organizationId,
      search: term,
      dateFrom: saleDateFilter.start,
      dateTo: saleDateFilter.end,
      limit: itemLimit,
      saleTypes: INVOICE_LINE_ITEM_SALE_TYPES,
    }),
  );
}

/**
 * Resolved once per dashboard fetch so count + page + stats pages share one
 * search_invoice_sale_ids pass (POS Dashboard #230 pattern). Does NOT gate
 * line-item search on header hits (item 1 excluded — would drop product matches).
 */
export type InvoiceSearchResolution = {
  saleTextFilter: string;
  lineItemSaleIds: string[];
  /**
   * Every bill whose number / customer / phone / salesman matches, found through the indexed
   * database search. null = not available or too many: filter the table by text instead.
   */
  headerSaleIds: string[] | null;
  /**
   * Every matching bill (header and line-item matches) when there are too many for an
   * `id=in.(…)` address but at most {@link SALES_ID_LIST_MAX}: the list then reads them through
   * `sales_in_id_list` (SQL 242) instead of an ILIKE over every bill of the shop.
   */
  idList?: string[] | null;
  searchMeta?: InvoiceDashboardSearchMeta;
};

/** Most bill ids one list request carries (the gateway refuses much longer addresses). */
const INVOICE_SEARCH_ID_FILTER_MAX = 200;


/**
 * The table page, the reconciled Pending tile and the export each resolve the same search.
 * Keep the answer briefly (like the POS dashboard) so one search runs the indexed header
 * search and the line-item search once, not once per caller.
 */
const invoiceSearchResolutionCache = new Map<
  string,
  { at: number; promise: Promise<InvoiceSearchResolution | null> }
>();
const INVOICE_SEARCH_CACHE_TTL_MS = 15_000;

/** Test hook: forget remembered searches. */
export function clearInvoiceSearchResolutionCache(): void {
  invoiceSearchResolutionCache.clear();
}

async function resolveInvoiceSearch(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
): Promise<InvoiceSearchResolution | null> {
  const searchStr = filters.debouncedSearch.trim();
  if (!searchStr) return null;
  const key = [
    filters.organizationId,
    searchStr.toLowerCase(),
    filters.saleDateFilter.start ?? "",
    filters.saleDateFilter.end ?? "",
  ].join("|");
  const now = Date.now();
  const cached = invoiceSearchResolutionCache.get(key);
  if (cached && now - cached.at < INVOICE_SEARCH_CACHE_TTL_MS) return cached.promise;
  const promise = resolveInvoiceSearchUncached(client, filters, searchStr).catch((err) => {
    invoiceSearchResolutionCache.delete(key);
    throw err;
  });
  invoiceSearchResolutionCache.set(key, { at: now, promise });
  if (invoiceSearchResolutionCache.size > 30) {
    for (const [k, v] of invoiceSearchResolutionCache) {
      if (now - v.at > INVOICE_SEARCH_CACHE_TTL_MS) invoiceSearchResolutionCache.delete(k);
    }
  }
  return promise;
}

async function resolveInvoiceSearchUncached(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
  searchStr: string,
): Promise<InvoiceSearchResolution | null> {

  const saleTextFilter =
    `sale_number.ilike.${pgFilterValue(`%${searchStr}%`)},` +
    `customer_name.ilike.${pgFilterValue(`%${searchStr}%`)},` +
    `customer_phone.ilike.${pgFilterValue(`%${searchStr}%`)},` +
    `salesman.ilike.${pgFilterValue(`%${searchStr}%`)}`;

  // With sales_in_id_list (SQL 242) a long id list fits in a request body, so the header search
  // keeps up to SALES_ID_LIST_MAX ids and also runs for one or two letters (it reads the shop's
  // bills without Row Level Security, which the plain ILIKE cannot).
  const canUseIdList =
    !salesIdListKnownMissing() && (await salesIdListAvailable(client, filters.organizationId));

  // Runs beside the line-item search; never throws (null = use the text filter).
  const headerIdsPromise = fetchSalesHeaderMatchIds(client, {
    organizationId: filters.organizationId,
    search: searchStr,
    saleTypes: INVOICE_LINE_ITEM_SALE_TYPES,
    dateFrom: filters.saleDateFilter.start,
    dateTo: filters.saleDateFilter.end,
    ...(canUseIdList ? { idCap: SALES_ID_LIST_MAX, minChars: 1 } : {}),
  });

  let lineItemSaleIds: string[] = [];
  let searchMeta: InvoiceDashboardSearchMeta | undefined;
  if (shouldUnionSaleItemsForInvoiceSearch(searchStr)) {
    const result = await withDashboardTimeout(
      fetchSaleIdsMatchingLineItems(
        client,
        filters.organizationId,
        filters.saleDateFilter,
        searchStr,
        INVOICE_LINE_ITEM_SEARCH_CAP,
      ),
      "Invoice dashboard line-item search",
    );
    lineItemSaleIds = result.saleIds;
    searchMeta = result.meta;
  }

  const headerSaleIds = await headerIdsPromise;
  return {
    saleTextFilter,
    lineItemSaleIds,
    headerSaleIds,
    idList: canUseIdList ? invoiceSearchIdList(headerSaleIds, lineItemSaleIds) : null,
    searchMeta,
  };
}

/** Exported for tests: the id list a search reads through sales_in_id_list, or null. */
export function invoiceSearchIdList(
  headerSaleIds: string[] | null,
  lineItemSaleIds: string[],
): string[] | null {
  if (!headerSaleIds) return null;
  const all = [...new Set([...headerSaleIds, ...lineItemSaleIds])];
  if (all.length <= INVOICE_SEARCH_ID_FILTER_MAX || all.length > SALES_ID_LIST_MAX) return null;
  return all;
}

/**
 * Where a list read starts: the sales table, or (for a search resolved to a long id list) the
 * same rows through sales_in_id_list. Filters, order and range go on top either way.
 */
function invoiceSalesSource(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
  select: string,
  resolution: InvoiceSearchResolution | null,
) {
  const cols = salesSelectForDcView(select, filters);
  if (resolution?.idList) return salesByIdList(client, filters.organizationId, resolution.idList, cols);
  return client.from("sales").select(cols);
}



/** Exported for tests: which `or` filter a resolved search puts on a sales query. */
export function applyResolvedInvoiceSearch(
  query: any,
  resolution: InvoiceSearchResolution | null,
): any {
  if (!resolution) return query;
  // Read through sales_in_id_list: the rows are already exactly the matches.
  if (resolution.idList) return query;
  // Header matches are known in full: list those bills (plus line-item matches) by id. Under
  // Row Level Security the text filter cannot use its indexes and reads every bill of the shop.
  if (
    resolution.headerSaleIds &&
    resolution.headerSaleIds.length + resolution.lineItemSaleIds.length <= INVOICE_SEARCH_ID_FILTER_MAX
  ) {
    return query.or(
      saleIdsOrFilter([...new Set([...resolution.headerSaleIds, ...resolution.lineItemSaleIds])]),
    );
  }
  if (resolution.lineItemSaleIds.length > 0) {
    return query.or(
      `${resolution.saleTextFilter},id.in.(${resolution.lineItemSaleIds.join(",")})`,
    );
  }
  return query.or(resolution.saleTextFilter);
}

function applyInvoiceDashboardFilters(query: any, filters: InvoiceDashboardFilters) {
  let q = query
    .eq("organization_id", filters.organizationId)
    .eq("sale_type", "invoice")
    .is("deleted_at", null);

  if (filters.deliveryFilter !== "all") {
    q = q.eq("delivery_status", filters.deliveryFilter);
  }
  if (filters.codOnly) {
    q = q.eq("is_cod", true);
  }
  if (filters.paymentStatusFilter.length > 0) {
    q = applyPaymentStatusFilterToSalesQuery(q, filters.paymentStatusFilter);
  }
  if (filters.shopFilter !== "all") {
    q = q.eq("shop_name", filters.shopFilter);
  }
  if (shouldApplyInvoiceUserFilter(filters.userFilter)) {
    q = q.eq("created_by", filters.userFilter);
  }
  if (filters.saleDateFilter.start) {
    q = q.gte("sale_date", filters.saleDateFilter.start);
  }
  if (filters.saleDateFilter.end) {
    q = q.lte("sale_date", filters.saleDateFilter.end);
  }
  if (filters.customerId) {
    q = q.eq("customer_id", filters.customerId);
  }
  return filterSalesForDcView(q, filters);
}

function buildFilteredSalesQuery(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
  select: string,
  resolution: InvoiceSearchResolution | null = null,
) {
  return applyInvoiceDashboardFilters(
    invoiceSalesSource(client, filters, select, resolution),
    filters,
  ).order(
    "created_at",
    { ascending: false },
  );
}

async function countFilteredInvoiceSales(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
  searchResolution: InvoiceSearchResolution | null = null,
): Promise<number> {
  const resolution =
    searchResolution ?? (await resolveInvoiceSearch(client, filters));
  // Phase 4: estimated = exact on small sets, planner on large (avoids
  // pgrst_source_count doubling every search page). UI still shows a number.
  // A long id list is counted exactly (at most SALES_ID_LIST_MAX bills); the ids go in the
  // request body, so it cannot be a HEAD request.
  let query: any = applyInvoiceDashboardFilters(
    resolution?.idList
      ? salesByIdList(client, filters.organizationId, resolution.idList, salesSelectForDcView("id", filters), {
          count: true,
        }).range(0, 0)
      : client.from("sales").select(salesSelectForDcView("id", filters), { count: "estimated", head: true }),
    filters,
  );
  query = applyResolvedInvoiceSearch(query, resolution);
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

function invoiceDashboardRpcErrorMessage(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null) {
    const e = error as { message?: string; details?: string; hint?: string };
    return e.message || e.details || e.hint || JSON.stringify(error);
  }
  return String(error);
}

const INVOICE_DASHBOARD_STATS_SELECT =
  "id, sale_number, customer_id, net_amount, discount_amount, flat_discount_amount, total_qty, delivery_status, payment_status, is_cancelled, paid_amount, sale_return_adjust, credit_applied";

function computeInvoiceDashboardStats(rows: any[]): InvoiceDashboardStats {
  return {
    totalInvoices: rows.length,
    totalAmount: rows.reduce(
      (sum, inv) => sum + Math.max(0, Number(inv.net_amount || 0)),
      0,
    ),
    totalDiscount: rows.reduce(
      (sum, inv) =>
        sum + Number(inv.discount_amount || 0) + Number(inv.flat_discount_amount || 0),
      0,
    ),
    totalQty: rows.reduce((sum, inv) => sum + Number(inv.total_qty || 0), 0),
    pendingAmount: rows.reduce((sum, inv) => {
      if (inv.is_cancelled === true || inv.payment_status === "cancelled") return sum;
      return sum + Math.max(0, Number(inv.outstanding ?? 0));
    }, 0),
    deliveredCount: rows.filter((inv) => inv.delivery_status === "delivered").length,
    deliveredAmount: rows
      .filter((inv) => inv.delivery_status === "delivered")
      .reduce((sum, inv) => sum + Math.max(0, Number(inv.net_amount || 0)), 0),
    undeliveredCount: rows.filter(
      (inv) => (inv.delivery_status || "undelivered") !== "delivered",
    ).length,
    undeliveredAmount: rows
      .filter((inv) => (inv.delivery_status || "undelivered") !== "delivered")
      .reduce((sum, inv) => sum + Math.max(0, Number(inv.net_amount || 0)), 0),
  };
}

/**
 * Fast client aggregation when RPC is missing/timed out (no receipt reconcile — cards only).
 * Never throws: a second failure must still leave the dashboard with a usable empty/partial path.
 */
async function fetchInvoiceDashboardStatsClient(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
): Promise<InvoiceDashboardStats> {
  if (!filters.organizationId) {
    return { ...EMPTY_INVOICE_DASHBOARD_STATS };
  }

  try {
    // One line-item RPC for the whole stats pagination loop (not once per 1,000-row page).
    const searchResolution = await resolveInvoiceSearch(client, filters);

    const PAGE_SIZE = 1000;
    let offset = 0;
    const allRows: any[] = [];

    while (true) {
      let query: any = buildFilteredSalesQuery(
        client,
        filters,
        INVOICE_DASHBOARD_STATS_SELECT,
        searchResolution,
      ).range(offset, offset + PAGE_SIZE - 1);
      query = applyResolvedInvoiceSearch(query, searchResolution);
      const { data, error } = await query;
      if (error) {
        console.warn(
          "get_invoice_dashboard_stats client fallback query failed:",
          invoiceDashboardRpcErrorMessage(error),
        );
        return { ...EMPTY_INVOICE_DASHBOARD_STATS };
      }
      if (!data?.length) break;
      allRows.push(...data);
      if (data.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    if (allRows.length === 0) {
      return { ...EMPTY_INVOICE_DASHBOARD_STATS };
    }

    // Tiles only: take the DC part out of mixed bills (rows, prints and payments keep it).
    const visibleRows = await saleRowsForDcView(client, allRows, filters);
    const displayRows = visibleRows.map(applyQuickInvoiceDisplayFields);
    const statsRows =
      filters.paymentStatusFilter.length > 0
        ? displayRows.filter((inv) => filters.paymentStatusFilter.includes(inv.payment_status))
        : displayRows.filter(
            (inv) =>
              inv.is_cancelled !== true &&
              inv.payment_status !== "cancelled" &&
              inv.payment_status !== "hold",
          );

    const baseStats = computeInvoiceDashboardStats(statsRows);
    try {
      const pendingAmount = await fetchInvoiceDashboardReconciledPendingAmount(client, filters);
      return { ...baseStats, pendingAmount };
    } catch {
      return baseStats;
    }
  } catch (err) {
    console.warn(
      "get_invoice_dashboard_stats client fallback failed:",
      invoiceDashboardRpcErrorMessage(err),
    );
    return { ...EMPTY_INVOICE_DASHBOARD_STATS };
  }
}

function parseInvoiceDashboardStatsRow(row: Partial<InvoiceDashboardStats>): InvoiceDashboardStats {
  return {
    totalInvoices: Number(row.totalInvoices ?? 0),
    totalAmount: Number(row.totalAmount ?? 0),
    totalDiscount: Number(row.totalDiscount ?? 0),
    totalQty: Number(row.totalQty ?? 0),
    pendingAmount: Number(row.pendingAmount ?? 0),
    deliveredCount: Number(row.deliveredCount ?? 0),
    deliveredAmount: Number(row.deliveredAmount ?? 0),
    undeliveredCount: Number(row.undeliveredCount ?? 0),
    undeliveredAmount: Number(row.undeliveredAmount ?? 0),
  };
}

function statsRowsForPendingSum(
  rows: any[],
  paymentStatusFilter: string[],
): any[] {
  if (paymentStatusFilter.length > 0) {
    return filterInvoiceDashboardRowsByPaymentStatus(rows, paymentStatusFilter);
  }
  return rows.filter(
    (inv) =>
      inv.is_cancelled !== true &&
      inv.payment_status !== "cancelled" &&
      inv.payment_status !== "hold",
  );
}

/**
 * Largest filter range (in invoices) the reconciled Pending tile will download.
 * Above this (e.g. All Time / This Year on big tenants) the tile keeps the
 * server RPC pendingAmount instead of pulling the whole range to the browser.
 */
export const INVOICE_DASHBOARD_RECONCILE_PENDING_MAX_ROWS = 1500;

/**
 * Sum outstanding using the same receipt reconcile as the dashboard table.
 * RPC pendingAmount can diverge when voucher splits differ from row reconcile.
 * Throws when the range exceeds {@link INVOICE_DASHBOARD_RECONCILE_PENDING_MAX_ROWS};
 * every caller falls back to the RPC value.
 */
export async function fetchInvoiceDashboardReconciledPendingAmount(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
): Promise<number> {
  if (!filters.organizationId) return 0;

  const searchResolution = await resolveInvoiceSearch(client, filters);
  const PAGE_SIZE = 500;
  let offset = 0;
  const allRows: any[] = [];

  while (true) {
    if (offset >= INVOICE_DASHBOARD_RECONCILE_PENDING_MAX_ROWS) {
      throw new Error(
        `Reconciled pending skipped: more than ${INVOICE_DASHBOARD_RECONCILE_PENDING_MAX_ROWS} invoices in range`,
      );
    }
    let query: any = buildFilteredSalesQuery(
      client,
      filters,
      INVOICE_DASHBOARD_LIST_SELECT,
      searchResolution,
    ).range(offset, offset + PAGE_SIZE - 1);
    query = applyResolvedInvoiceSearch(query, searchResolution);
    const { data, error } = await query;
    if (error) throw error;
    if (!data?.length) break;
    allRows.push(...data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  if (allRows.length === 0) return 0;

  const reconciled: any[] = [];
  for (let i = 0; i < allRows.length; i += PAGE_SIZE) {
    const batch = allRows.slice(i, i + PAGE_SIZE);
    reconciled.push(...(await reconcileInvoiceDashboardRows(client, filters, batch)));
  }

  return sumInvoiceDashboardOutstanding(
    statsRowsForPendingSum(reconciled, filters.paymentStatusFilter),
  );
}

/** Server-side summary tiles; falls back to client scan when RPC is unavailable. Never throws. */
export type FetchInvoiceDashboardStatsOptions = {
  /**
   * When true, blocks on a full-range receipt reconcile to replace pendingAmount.
   * Default false — run {@link fetchInvoiceDashboardReconciledPendingAmount} in a
   * background query so KPI tiles paint immediately from the RPC.
   */
  reconcilePending?: boolean;
};

export async function fetchInvoiceDashboardStats(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
  options?: FetchInvoiceDashboardStatsOptions,
): Promise<InvoiceDashboardStats> {
  if (!filters.organizationId) {
    return { ...EMPTY_INVOICE_DASHBOARD_STATS };
  }

  // The stats RPC does not know DC or COD; the row scan takes it out (or keeps only it).
  if (filters.hideDc || filters.onlyDc || filters.codOnly) {
    return fetchInvoiceDashboardStatsClient(client, filters);
  }

  try {
    const { data, error } = await client.rpc("get_invoice_dashboard_stats", {
      p_organization_id: filters.organizationId,
      p_date_from: filters.saleDateFilter.start,
      p_date_to: filters.saleDateFilter.end,
      p_filters: buildInvoiceDashboardRpcFilters(filters),
      p_search: filters.debouncedSearch.trim() || null,
      p_customer_id: filters.customerId || null,
    });

    if (error) {
      console.warn(
        "get_invoice_dashboard_stats RPC failed, using client fallback:",
        invoiceDashboardRpcErrorMessage(error),
      );
      logIfStatementTimeout("get_invoice_dashboard_stats", filters.organizationId, error);
      return fetchInvoiceDashboardStatsClient(client, filters);
    }

    const stats = parseInvoiceDashboardStatsRow((data || {}) as Partial<InvoiceDashboardStats>);
    if (options?.reconcilePending !== true) {
      return stats;
    }
    try {
      const pendingAmount = await fetchInvoiceDashboardReconciledPendingAmount(client, filters);
      return { ...stats, pendingAmount };
    } catch (pendingErr) {
      console.warn(
        "invoice dashboard reconciled pendingAmount failed, using RPC value:",
        invoiceDashboardRpcErrorMessage(pendingErr),
      );
      return stats;
    }
  } catch (err) {
    console.warn(
      "get_invoice_dashboard_stats RPC failed, using client fallback:",
      invoiceDashboardRpcErrorMessage(err),
    );
    return fetchInvoiceDashboardStatsClient(client, filters);
  }
}

/** @deprecated Use fetchInvoiceDashboardStats */
export const fetchInvoiceDashboardStatsViaRpc = fetchInvoiceDashboardStats;

const SR_RECONCILE_TOLERANCE = 0.005;

/**
 * Oldest sale_date (YYYY-MM-DD) among the visible page rows — used as a receipt
 * lower bound when no period filter is set (All Time). Receipts can never predate
 * the invoice they settle, so this cannot drop a relevant voucher.
 */
function oldestSaleDateOnPage(invoices: any[]): string | null {
  let oldest: string | null = null;
  for (const inv of invoices) {
    const raw = inv?.sale_date ?? inv?.created_at;
    if (!raw) continue;
    const ymd = String(raw).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
    if (oldest === null || ymd < oldest) oldest = ymd;
  }
  if (!oldest) return null;
  // Pad a year back so advances/credit notes raised before the invoice still count.
  const d = new Date(`${oldest}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

/** Kill-switch: display-time khata FIFO (party ledger pool). Off = DB/reconcile rows only. */
export const ENABLE_KHATA_FIFO = false;

/** ₹1 gate + status tolerance — matches dashboard settlement conventions. */
const KHATA_FIFO_TOLERANCE = 1;

const roundKhataMoney = (value: number): number =>
  Math.round(Number(value || 0) * 100) / 100;

const clampKhata = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

function khataInvoiceFace(netAmount: number, saleReturnAdjust: number): number {
  return roundKhataMoney(
    Math.max(0, Number(netAmount || 0) - Number(saleReturnAdjust || 0)),
  );
}

function khataDisplayStatus(displayOutstanding: number, face: number): string {
  const out = roundKhataMoney(displayOutstanding);
  const faceR = roundKhataMoney(face);
  if (out <= 0.01) return "completed";
  if (out > 0.01 && out < faceR - 0.01) return "partial";
  return "pending";
}

/** Dashboard badge — when khata FIFO is off, trust DB payment_status (no outstanding override). */
export function getInvoiceDashboardDisplayStatus(invoice: {
  payment_status?: string | null;
  outstanding?: number | null;
  is_cancelled?: boolean | null;
  net_amount?: number | null;
  paid_amount?: number | null;
  sale_return_adjust?: number | null;
  credit_applied?: number | null;
}): string {
  if (invoice.is_cancelled === true || invoice.payment_status === "cancelled") {
    return "cancelled";
  }
  if (invoice.payment_status === "hold") {
    return "hold";
  }
  if (!ENABLE_KHATA_FIFO) {
    return invoice.payment_status || "pending";
  }
  const outstanding = roundKhataMoney(
    Math.max(0, Number(invoice.outstanding ?? invoiceOutstandingAmount(invoice as Parameters<typeof invoiceOutstandingAmount>[0]))),
  );
  if (outstanding <= 0.01) {
    return "completed";
  }
  if (invoice.payment_status === "partial") return "partial";
  if (invoice.payment_status === "completed") return "completed";
  return invoice.payment_status || "pending";
}

/** Excel / print label matching the Sales Invoice Dashboard status badge. */
export function formatInvoiceDashboardPaymentStatusLabel(invoice: {
  payment_status?: string | null;
  outstanding?: number | null;
  is_cancelled?: boolean | null;
  net_amount?: number | null;
  paid_amount?: number | null;
  sale_return_adjust?: number | null;
  credit_applied?: number | null;
}): string {
  const status = getInvoiceDashboardDisplayStatus(invoice);
  if (status === "completed") return "Paid";
  if (status === "partial") return "Partial";
  if (status === "cancelled") return "Cancelled";
  if (status === "hold") return "Hold";
  return "Not Paid";
}

export function filterInvoiceDashboardRowsByPaymentStatus<T extends {
  payment_status?: string | null;
  outstanding?: number | null;
  is_cancelled?: boolean | null;
}>(rows: T[], paymentStatusFilter: string[]): T[] {
  if (paymentStatusFilter.length === 0) return rows;
  return rows.filter((inv) =>
    paymentStatusFilter.includes(getInvoiceDashboardDisplayStatus(inv)),
  );
}

export function sumInvoiceDashboardOutstanding(rows: any[]): number {
  return roundKhataMoney(
    rows.reduce((sum, inv) => {
      if (inv.is_cancelled === true || inv.payment_status === "cancelled") return sum;
      if (inv.payment_status === "hold") return sum;
      const outstanding = Math.max(
        0,
        Number(inv.outstanding ?? invoiceOutstandingAmount(inv)),
      );
      return sum + outstanding;
    }, 0),
  );
}

type KhataFifoSaleRow = {
  id: string;
  customer_id: string | null;
  sale_date: string | null;
  created_at: string | null;
  net_amount: number | null;
  sale_return_adjust: number | null;
  sale_number?: string | null;
  is_cancelled?: boolean | null;
  payment_status?: string | null;
};

/**
 * Display-time FIFO for khata customers whose per-invoice receipt reconcile
 * overstates pending vs authoritative party ledger net. Read-only — no DB writes.
 */
export async function applyDisplayFifoForKhataCustomers(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
  reconciledRows: any[],
): Promise<any[]> {
  if (reconciledRows.length === 0 || !filters.organizationId) {
    return reconciledRows;
  }

  const pageCustomerIds = [
    ...new Set(
      reconciledRows
        .map((row) => row.customer_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (pageCustomerIds.length === 0) {
    return reconciledRows;
  }

  const { data: partyRows, error: partyError } = await client.rpc(
    "get_customer_party_balances",
    { p_organization_id: filters.organizationId },
  );
  if (partyError) {
    console.warn("applyDisplayFifoForKhataCustomers: party balances RPC failed", partyError);
    return reconciledRows;
  }

  const ledgerNetDrByCustomer = new Map<string, number>();
  for (const row of partyRows || []) {
    const customerId = String((row as { customer_id?: string }).customer_id ?? "");
    if (!customerId) continue;
    const signedBalance = Number((row as { signed_balance?: number }).signed_balance ?? 0);
    ledgerNetDrByCustomer.set(
      customerId,
      roundKhataMoney(partyDebtorNetFromRpcRow({ signed_balance: signedBalance })),
    );
  }

  // Every bill of these customers: with some dropped at 1,000 rows, balances landed on wrong bills.
  let fullSales: KhataFifoSaleRow[];
  try {
    fullSales = await fetchInIdBatches<KhataFifoSaleRow>(pageCustomerIds, (batch) =>
      client
        .from("sales")
        .select(
          "id, customer_id, sale_date, created_at, net_amount, sale_return_adjust, sale_number, is_cancelled, payment_status",
        )
        .eq("organization_id", filters.organizationId)
        .eq("sale_type", "invoice")
        .in("customer_id", batch)
        .is("deleted_at", null)
        .eq("is_cancelled", false)
        .order("id"),
    );
  } catch (fullSalesError) {
    console.warn("applyDisplayFifoForKhataCustomers: full sales fetch failed", fullSalesError);
    return reconciledRows;
  }
  if (fullSales.length === 0) {
    return reconciledRows;
  }

  const splitBySale = await fetchSaleReceiptSplitsForInvoices(
    client,
    filters.organizationId,
    fullSales.map((sale) => ({
      id: sale.id,
      sale_number: sale.sale_number ?? "",
      customer_id: sale.customer_id,
    })),
    {
      voucherDateFrom: filters.voucherDateFrom,
      voucherDateTo: filters.voucherDateTo,
    },
  );

  const reconciledOutstandingById = new Map<string, number>();
  for (const row of reconciledRows) {
    if (row?.id) {
      reconciledOutstandingById.set(String(row.id), roundKhataMoney(Number(row.outstanding ?? 0)));
    }
  }

  const outstandingById = new Map<string, number>();
  const faceById = new Map<string, number>();

  for (const sale of fullSales) {
    if (!sale.id || !sale.customer_id) continue;

    const rec = reconcileSaleInvoiceWithSplit(sale, splitBySale.get(sale.id) ?? null);
    const rawFace = khataInvoiceFace(
      Number(sale.net_amount || 0),
      Number(sale.sale_return_adjust || 0),
    );
    const reconciledOutstanding =
      reconciledOutstandingById.get(sale.id) ?? roundKhataMoney(rec.outstanding);
    const face = roundKhataMoney(Math.min(rawFace, reconciledOutstanding));

    outstandingById.set(sale.id, reconciledOutstanding);
    faceById.set(sale.id, face);
  }

  const crudeSumByCustomer = new Map<string, number>();
  for (const sale of fullSales) {
    if (!sale.customer_id) continue;
    const out = outstandingById.get(sale.id) ?? 0;
    crudeSumByCustomer.set(
      sale.customer_id,
      roundKhataMoney((crudeSumByCustomer.get(sale.customer_id) ?? 0) + out),
    );
  }

  const gatedCustomerIds = new Set<string>();
  for (const customerId of pageCustomerIds) {
    const crudeSum = crudeSumByCustomer.get(customerId) ?? 0;
    const ledgerNetDr = ledgerNetDrByCustomer.get(customerId) ?? 0;
    if (crudeSum > ledgerNetDr + KHATA_FIFO_TOLERANCE) {
      gatedCustomerIds.add(customerId);
    }
  }

  if (gatedCustomerIds.size === 0) {
    return reconciledRows;
  }

  const displayByInvoiceId = new Map<
    string,
    { outstanding: number; payment_status: string }
  >();

  for (const customerId of gatedCustomerIds) {
    const customerSales = fullSales
      .filter((sale) => sale.customer_id === customerId)
      .sort((a, b) => {
        const dateA = String(a.sale_date ?? "");
        const dateB = String(b.sale_date ?? "");
        if (dateA !== dateB) return dateA.localeCompare(dateB);
        return String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));
      });

    const ledgerNetDr = ledgerNetDrByCustomer.get(customerId) ?? 0;
    let invoiceFaceTotal = 0;
    for (const sale of customerSales) {
      invoiceFaceTotal += faceById.get(sale.id) ?? 0;
    }
    invoiceFaceTotal = roundKhataMoney(invoiceFaceTotal);

    const pool = roundKhataMoney(invoiceFaceTotal - ledgerNetDr);
    let remaining = pool;

    for (const sale of customerSales) {
      const face = faceById.get(sale.id) ?? 0;
      const absorbed = roundKhataMoney(clampKhata(remaining, 0, face));
      const displayOutstanding = roundKhataMoney(face - absorbed);
      displayByInvoiceId.set(sale.id, {
        outstanding: displayOutstanding,
        payment_status: khataDisplayStatus(displayOutstanding, face),
      });
      remaining = roundKhataMoney(remaining - absorbed);
    }
  }

  return reconciledRows.map((row) => {
    if (!row?.customer_id || !gatedCustomerIds.has(row.customer_id)) {
      return row;
    }
    if (row.is_cancelled === true || row.payment_status === "cancelled") {
      return row;
    }
    if (row.payment_status === "hold") {
      return row;
    }
    const display = displayByInvoiceId.get(String(row.id));
    if (!display) {
      return row;
    }
    return {
      ...row,
      outstanding: display.outstanding,
      payment_status: display.payment_status,
    };
  });
}

export type InvoiceDashboardPageOptions = {
  page: number;
  pageSize: number;
  /** When false, skip receipt reconcile for faster first paint (use sourceRows + reconcile query). */
  reconcile?: boolean;
};

export type InvoiceDashboardPageResult = {
  invoices: any[];
  totalCount: number;
  /** Raw DB rows for background reconcile (omitted when reconcile: true). */
  sourceRows?: any[];
  searchMeta?: InvoiceDashboardSearchMeta;
};


export async function reconcileInvoiceDashboardRows(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
  invoices: any[],
): Promise<any[]> {
  if (invoices.length === 0) return [];

  const splitBySale = new Map<string, SaleReceiptVoucherSplit>();
  const splitOpts = {
    // All Time has no period bounds — bound customer receipts by the oldest sale
    // on this page instead of pulling each customer's full voucher history.
    voucherDateFrom:
      filters.voucherDateFrom ?? oldestSaleDateOnPage(invoices),
    voucherDateTo: filters.voucherDateTo,
  };
  const batchSplit = await fetchSaleReceiptSplitsForInvoices(
    client,
    filters.organizationId,
    invoices.map((inv: any) => ({
      id: inv.id,
      sale_number: inv.sale_number,
      customer_id: inv.customer_id,
    })),
    splitOpts,
  );
  batchSplit.forEach((v, k) => splitBySale.set(k, v));

  const saleIdsNeedingItemsGross = invoices
    .filter((inv: any) => Number(inv.sale_return_adjust || 0) > SR_RECONCILE_TOLERANCE)
    .map((inv: any) => inv.id)
    .filter(Boolean);
  const itemsGrossBySale = await fetchItemsGrossBySaleId(client, saleIdsNeedingItemsGross);

  let linkedReturns: Array<{
    linked_sale_id: string | null;
    return_date: string | null;
    return_number: string | null;
  }> = [];
  if (saleIdsNeedingItemsGross.length > 0) {
    const { data } = await client
      .from("sale_returns")
      .select("linked_sale_id, return_date, return_number")
      .eq("organization_id", filters.organizationId)
      .in("linked_sale_id", saleIdsNeedingItemsGross)
      .is("deleted_at", null);
    linkedReturns = data || [];
  }

  let rows = invoices.map((inv: any) => {
      const isInvCancelled = inv.is_cancelled === true || inv.payment_status === "cancelled";
      if (isInvCancelled) {
        return { ...inv, payment_status: "cancelled" as const, outstanding: 0 };
      }
      if (inv.payment_status === "hold") {
        return { ...inv };
      }
      const rec = reconcileSaleInvoiceWithSplit(
        { ...inv, items_gross: itemsGrossBySale.get(inv.id) ?? null },
        splitBySale.get(inv.id) ?? null,
      );
      const cnAdjustYmd =
        Number(inv.sale_return_adjust || 0) > 0.005
          ? resolveCnAdjustDateForSale(inv.id, [], linkedReturns || [])
          : null;
      return {
        ...inv,
        paid_amount: rec.paid_amount,
        payment_status: rec.payment_status,
        outstanding: rec.outstanding,
        cn_adjust_date: cnAdjustYmd,
      };
    });

  if (ENABLE_KHATA_FIFO) {
    rows = await applyDisplayFifoForKhataCustomers(client, filters, rows);
  }

  return rows;
}

/** Server-side paginated invoice rows with per-page reconcile (stats via RPC). */
export async function fetchInvoiceDashboardPage(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
  options: InvoiceDashboardPageOptions,
): Promise<InvoiceDashboardPageResult> {
  if (!filters.organizationId) {
    return { invoices: [], totalCount: 0 };
  }

  const reconcile = options.reconcile !== false;
  const from = (options.page - 1) * options.pageSize;
  const to = from + options.pageSize - 1;
  const select = reconcile ? INVOICE_DASHBOARD_SALES_SELECT : INVOICE_DASHBOARD_LIST_SELECT;

  // Resolve search once — count + page previously each ran the line-item search RPC.
  const searchResolution = await resolveInvoiceSearch(client, filters);

  // Match export/unified fetch: range before search filters (not range after .or()).
  const fetchPageRows = async () => {
    let query: any = buildFilteredSalesQuery(client, filters, select, searchResolution).range(from, to);
    query = applyResolvedInvoiceSearch(query, searchResolution);
    return query;
  };
  let totalCount: number;
  let dataResult: any;
  if (searchResolution) {
    // Most searches fit on one page: skip the count query unless the page is full.
    dataResult = await fetchPageRows();
    if (dataResult.error) throw dataResult.error;
    totalCount =
      totalFromShortPage(from, dataResult.data?.length ?? 0, options.pageSize) ??
      (await countFilteredInvoiceSales(client, filters, searchResolution));
  } else {
    [totalCount, dataResult] = await Promise.all([
      countFilteredInvoiceSales(client, filters, searchResolution),
      fetchPageRows(),
    ]);
  }
  const { data, error } = dataResult;
  if (error) throw error;

  const pageRows = data || [];
  if (pageRows.length === 0) {
    return { invoices: [], totalCount, searchMeta: searchResolution?.searchMeta };
  }

  if (!reconcile) {
    const quickDisplay = pageRows.map(applyQuickInvoiceDisplayFields);
    const invoices =
      filters.paymentStatusFilter.length > 0
        ? quickDisplay.filter((inv: any) =>
            filters.paymentStatusFilter.includes(inv.payment_status),
          )
        : quickDisplay;
    return { invoices, totalCount, sourceRows: pageRows, searchMeta: searchResolution?.searchMeta };
  }

  const normalized = await reconcileInvoiceDashboardRows(client, filters, pageRows);
  const invoices =
    filters.paymentStatusFilter.length > 0
      ? normalized.filter((inv: any) =>
          filters.paymentStatusFilter.includes(inv.payment_status),
        )
      : normalized;

  return { invoices, totalCount, searchMeta: searchResolution?.searchMeta };
}

/**
 * All dashboard-matching invoices for Excel export.
 * Reconciles paid/status from receipts (same as the table) then applies the
 * payment filter on the computed status so stale `payment_status='pending'`
 * paid bills are not exported as Pending.
 */
export async function fetchInvoiceDashboardExportRows(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
): Promise<any[]> {
  if (!filters.organizationId) return [];

  const searchResolution = await resolveInvoiceSearch(client, filters);
  const pageSize = 500;
  const allRows: any[] = [];
  let offset = 0;

  for (;;) {
    let query: any = applyInvoiceDashboardFilters(
      invoiceSalesSource(client, filters, INVOICE_DASHBOARD_LIST_SELECT, searchResolution),
      filters,
    )
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    query = applyResolvedInvoiceSearch(query, searchResolution);
    const { data, error } = await query;
    if (error) throw error;
    const pageRows = data || [];
    if (pageRows.length === 0) break;
    allRows.push(...pageRows);
    if (pageRows.length < pageSize) break;
    offset += pageSize;
  }

  if (allRows.length === 0) return [];

  const normalized: any[] = [];
  for (let i = 0; i < allRows.length; i += pageSize) {
    const batch = allRows.slice(i, i + pageSize);
    const reconciled = await reconcileInvoiceDashboardRows(client, filters, batch);
    normalized.push(...reconciled);
  }

  if (filters.paymentStatusFilter.length === 0) return normalized;
  return filterInvoiceDashboardRowsByPaymentStatus(normalized, filters.paymentStatusFilter);
}

/** Default weekly range — matches SalesInvoiceDashboard initial periodFilter. */
export function buildDefaultWeeklyInvoiceDashboardFilters(
  organizationId: string,
): InvoiceDashboardFilters {
  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 6);
  const pad = (n: number) => String(n).padStart(2, "0");
  const startYmd = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  const endYmd = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

  return {
    organizationId,
    debouncedSearch: "",
    deliveryFilter: "all",
    paymentStatusFilter: [],
    shopFilter: "all",
    userFilter: "all",
    saleDateFilter: {
      start: `${startYmd}T00:00:00`,
      end: `${endYmd}T23:59:59.999`,
    },
    voucherDateFrom: startYmd,
    voucherDateTo: endYmd,
  };
}

export const INVOICE_DASHBOARD_DEFAULT_PAGE_SIZE = 50;

export type InvoiceDashboardDisplayRowsInput = {
  dashboardPage?: {
    invoices?: any[];
    totalCount?: number;
    sourceRows?: any[];
  } | null;
  reconciledPageInvoices?: any[] | null;
  /** Joined sale ids from the current page fetch — empty when search/filter matched nothing. */
  reconcileSourceKey: string;
};

/**
 * Pick table rows for the current filter/search. Never reuse background-reconcile cache
 * when the page fetch returned no source rows (search with 0 hits kept showing the prior page).
 */
export function resolveInvoiceDashboardDisplayRows(
  input: InvoiceDashboardDisplayRowsInput,
): any[] {
  const quickRows = input.dashboardPage?.invoices ?? [];
  if ((input.dashboardPage?.totalCount ?? 0) === 0) {
    return quickRows;
  }
  if (!input.reconcileSourceKey.length) {
    return quickRows;
  }
  return input.reconciledPageInvoices ?? quickRows;
}

export const INVOICE_DASHBOARD_QUERY_KEY = "invoice-dashboard-unified" as const;

/** Short FNV-1a hash of a string (query-key part, not security). */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Page identity plus every field of each row, so any change to a bill on this page starts a
 * fresh reconcile query.
 *
 * Before (Dec 2026): only id / payment status / paid / sale return were in the key. A bill
 * edited on the Sale Bill (inclusive GST switched to exclusive, so a new Net amount) kept its
 * key when its paid amount and status did not change. The reconcile query then kept, or
 * re-ran with the page's old rows, the old Net amount, and the dashboard showed the amount
 * from before the edit although the bill was saved right.
 */
export function invoiceDashboardReconcileSourceKey(
  sourceRows: Array<Record<string, unknown> & { id?: string }> | null | undefined,
): string {
  if (!sourceRows?.length) return "";
  return sourceRows
    .map((row) => {
      let body: string;
      try {
        body = JSON.stringify(row) ?? "";
      } catch {
        body = "";
      }
      return [
        row.id ?? "",
        row.payment_status ?? "",
        row.paid_amount ?? "",
        row.sale_return_adjust ?? "",
        shortHash(body),
      ].join(":");
    })
    .join(",");
}

export function invalidateInvoiceDashboardQueries(
  queryClient: QueryClient,
  organizationId?: string,
) {
  invalidateAndRefetchWithQueryFn(
    queryClient,
    organizationId
      ? [INVOICE_DASHBOARD_QUERY_KEY, organizationId]
      : [INVOICE_DASHBOARD_QUERY_KEY],
  );
}

function patchInvoiceDashboardCachedRows(
  queryClient: QueryClient,
  organizationId: string,
  patchRow: (inv: any) => any,
) {
  queryClient.setQueriesData(
    { queryKey: [INVOICE_DASHBOARD_QUERY_KEY, organizationId] },
    (old: unknown) => {
      if (!old) return old;
      if (Array.isArray(old)) {
        return old.map(patchRow);
      }
      if (typeof old === "object") {
        const row = old as {
          invoices?: any[];
          sourceRows?: any[];
        };
        if (Array.isArray(row.invoices) || Array.isArray(row.sourceRows)) {
          return {
            ...row,
            invoices: row.invoices?.map(patchRow),
            sourceRows: row.sourceRows?.map(patchRow),
          };
        }
      }
      return old;
    },
  );
}

/** Instant delivery badge update — avoids waiting on reconcile refetch + keepPreviousData. */
export function patchInvoiceDashboardDeliveryStatus(
  queryClient: QueryClient,
  organizationId: string,
  saleId: string,
  deliveryStatus: string,
) {
  patchInvoiceDashboardCachedRows(queryClient, organizationId, (inv) =>
    inv?.id === saleId ? { ...inv, delivery_status: deliveryStatus } : inv,
  );
}

export type InvoiceDashboardPaymentPatch = {
  paid_amount: number;
  payment_status: string;
  outstanding?: number;
  sale_return_adjust?: number;
};

/** Instant payment-status badge update — mirrors delivery patch for reconcile + page caches. */
export function patchInvoiceDashboardPaymentFields(
  queryClient: QueryClient,
  organizationId: string,
  saleId: string,
  patch: InvoiceDashboardPaymentPatch,
) {
  patchInvoiceDashboardCachedRows(queryClient, organizationId, (inv) => {
    if (inv?.id !== saleId) return inv;
    const net = Number(inv.net_amount || 0);
    const sra = patch.sale_return_adjust ?? Number(inv.sale_return_adjust || 0);
    const outstanding =
      patch.outstanding ??
      Math.max(0, Math.round(net - sra - Number(patch.paid_amount || 0)));
    return {
      ...inv,
      paid_amount: patch.paid_amount,
      payment_status: patch.payment_status,
      outstanding,
      ...(patch.sale_return_adjust !== undefined
        ? { sale_return_adjust: patch.sale_return_adjust }
        : {}),
    };
  });
}

export async function refetchInvoiceDashboardQueries(
  queryClient: QueryClient,
  organizationId: string,
) {
  invalidateInvoiceDashboardQueries(queryClient, organizationId);
  await queryClient.refetchQueries({
    queryKey: [INVOICE_DASHBOARD_QUERY_KEY, organizationId],
    type: "active",
  });
}

/** React Query prefetch bundle for post-login warm (weekly default filters). */
export function invoiceDashboardPrefetchQueryOptions(
  client: SupabaseClient,
  organizationId: string,
  pageSize: number = INVOICE_DASHBOARD_DEFAULT_PAGE_SIZE,
) {
  const filters = buildDefaultWeeklyInvoiceDashboardFilters(organizationId);
  const queryKey = [
    "invoice-dashboard-unified",
    organizationId,
    "",
    "all",
    [] as string[],
    "all",
    "all",
    filters.voucherDateFrom,
    filters.voucherDateTo,
    1,
    pageSize,
  ] as const;

  return {
    queryKey,
    queryFn: () =>
      fetchInvoiceDashboardPage(client, filters, {
        page: 1,
        pageSize,
        reconcile: false,
      }),
  };
}

/** Full filtered fetch for export paths (not used by paginated table). */
export async function fetchInvoiceDashboardUnified(
  client: SupabaseClient,
  filters: InvoiceDashboardFilters,
): Promise<InvoiceDashboardUnifiedResult> {
  if (!filters.organizationId) {
    return { invoices: [], stats: { ...EMPTY_INVOICE_DASHBOARD_STATS }, totalCount: 0 };
  }

  // One line-item RPC for the whole export pagination loop.
  const searchResolution = await resolveInvoiceSearch(client, filters);

  const PAGE_SIZE = 1000;
  let offset = 0;
  const allInvoices: any[] = [];

  while (true) {
    let query: any = buildFilteredSalesQuery(
      client,
      filters,
      INVOICE_DASHBOARD_SALES_SELECT,
      searchResolution,
    ).range(offset, offset + PAGE_SIZE - 1);
    query = applyResolvedInvoiceSearch(query, searchResolution);
    const { data, error } = await query;
    if (error) throw error;
    if (!data?.length) break;
    allInvoices.push(...data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  if (allInvoices.length === 0) {
    return { invoices: [], stats: { ...EMPTY_INVOICE_DASHBOARD_STATS }, totalCount: 0 };
  }

  const normalized = await reconcileInvoiceDashboardRows(client, filters, allInvoices);
  const filteredForTable =
    filters.paymentStatusFilter.length > 0
      ? normalized.filter((inv: any) =>
          filters.paymentStatusFilter.includes(inv.payment_status),
        )
      : normalized;

  return {
    invoices: filteredForTable,
    stats: { ...EMPTY_INVOICE_DASHBOARD_STATS },
    totalCount: filteredForTable.length,
  };
}

/** Repair stale paid_amount / payment_status for the visible table page only (deferred). */
export async function syncVisibleInvoiceStaleFields(
  client: SupabaseClient,
  organizationId: string,
  visibleInvoices: any[],
  voucherDateFrom: string | null,
  voucherDateTo: string | null,
): Promise<boolean> {
  const pageInvoices = visibleInvoices.filter(
    (inv: any) => inv?.id && !inv.is_cancelled && inv.payment_status !== "hold",
  );
  if (pageInvoices.length === 0) return false;

  const splitBySale = await fetchSaleReceiptSplitsForInvoices(
    client,
    organizationId,
    pageInvoices.map((inv: any) => ({
      id: inv.id,
      sale_number: inv.sale_number,
      customer_id: inv.customer_id,
    })),
    { voucherDateFrom, voucherDateTo },
  );

  const saleIdsNeedingItemsGross = pageInvoices
    .filter((inv: any) => Number(inv.sale_return_adjust || 0) > SR_RECONCILE_TOLERANCE)
    .map((inv: any) => inv.id)
    .filter(Boolean);
  const itemsGrossBySale = await fetchItemsGrossBySaleId(client, saleIdsNeedingItemsGross);

  return syncStaleInvoicePaymentFields(
    client,
    organizationId,
    pageInvoices,
    splitBySale,
    itemsGrossBySale,
  );
}

/** Repair stale paid_amount / payment_status for visible page rows only (min writes). */
export async function syncStaleInvoicePaymentFields(
  client: SupabaseClient,
  organizationId: string,
  pageInvoices: any[],
  splitBySale: Map<string, SaleReceiptVoucherSplit>,
  itemsGrossBySale: Map<string, number>,
): Promise<boolean> {
  const staleUpdates = pageInvoices
    .filter((inv: any) => !inv.is_cancelled && inv.payment_status !== "hold")
    .map((inv: any) => {
      const split = splitBySale.get(inv.id) ?? { cash: 0, cn: 0, adv: 0, discount: 0 };
      const rec = reconcileSaleInvoiceWithSplit(
        { ...inv, items_gross: itemsGrossBySale.get(inv.id) ?? null },
        split,
      );
      const { paymentStatus: derivedStatus } = derivePaidAndStatus({
        netAmount: Number(inv.net_amount || 0),
        saleReturnAdjust: Number(inv.sale_return_adjust || 0),
        cashReceived: split.cash,
        advanceApplied: split.adv,
        cnApplied: split.cn,
        discountGiven: split.discount,
        paymentMethod: inv.payment_method,
      });
      warnSettlementPathMismatch(
        "SalesInvoiceDashboard.staleNormalize",
        rec.payment_status,
        derivedStatus,
      );
      return {
        inv,
        normalizedPaid: rec.paid_amount,
        normalizedStatus: rec.payment_status,
        supportedPaid: maxSupportedPaid(inv, split),
      };
    })
    .filter(
      ({ inv, normalizedPaid, normalizedStatus, supportedPaid }) =>
        (Math.abs(Number(inv.paid_amount || 0) - normalizedPaid) > 0.009 ||
          (inv.payment_status || "pending") !== normalizedStatus) &&
        // Never persist a higher paid amount that no receipt or counter tender supports.
        shouldPersistReconciledPaid(Number(inv.paid_amount || 0), normalizedPaid, supportedPaid),
    );

  if (staleUpdates.length === 0) return false;

  // Settle the bills that look off with the database's own rule (compute_sale_settlement): the
  // figure above adds the counter payment AND the receipt made from it ("Counter payment received
  // for sale …"), which wrote too high a paid amount (VASTRAKALA POS/26-27/803, Nov 2026).
  await Promise.all(
    staleUpdates.map(({ inv }) =>
      applyRecomputedSalePaymentState(inv.id, organizationId, client).catch(() => null),
    ),
  );
  return true;
}
