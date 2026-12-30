import { supabase } from "@/integrations/supabase/client";
import type { PurchaseDashboardSummary } from "@/utils/purchaseDashboardSummary";
import { logIfPermissionDenied } from "@/lib/statementTimeoutLog";
import {
  fetchPurchaseBillIdsMatchingLineItems,
  purchaseBillDisplaySupplierName,
  purchaseBillTextSearchFilterForOrg,
  purchaseSearchOrFilter,
} from "@/utils/purchaseBillDashboardSearch";

export type PurchaseBillDashboardRow = {
  id: string;
  supplier_id?: string | null;
  /** Display name: master when resolved, else snapshot. */
  supplier_name?: string | null;
  suppliers?: { supplier_name?: string | null } | null;
  supplier_invoice_no?: string | null;
  software_bill_no?: string | null;
  bill_date?: string | null;
  bill_entry_at?: string | null;
  gross_amount?: number | null;
  discount_amount?: number | null;
  gst_amount?: number | null;
  net_amount?: number | null;
  notes?: string | null;
  created_at?: string | null;
  created_by?: string | null;
  payment_status?: string | null;
  paid_amount?: number | null;
  total_qty?: number | null;
  total_items?: number | null;
  is_dc_purchase?: boolean | null;
  bill_image_url?: string | null;
  is_locked?: boolean | null;
  is_cancelled?: boolean | null;
  cancelled_at?: string | null;
  cancelled_reason?: string | null;
  purchase_return_adjust?: number | null;
  pr_adjust_date?: string | null;
};

const BILL_LIST_SELECT =
  "id, supplier_id, supplier_name, supplier_invoice_no, software_bill_no, bill_date, bill_entry_at, gross_amount, discount_amount, gst_amount, net_amount, notes, created_at, created_by, payment_status, paid_amount, total_qty, total_items, is_dc_purchase, bill_image_url, is_locked, is_cancelled, cancelled_at, cancelled_reason, suppliers(supplier_name)";

/**
 * Prefer embedded master name; for RPC rows (no embed) batch-resolve once.
 * Overwrites `supplier_name` with master ?? snapshot so UI callers stay unchanged.
 */
async function withMasterSupplierNames(
  bills: PurchaseBillDashboardRow[],
  organizationId: string,
  signal?: AbortSignal,
): Promise<PurchaseBillDashboardRow[]> {
  if (bills.length === 0) return bills;

  const hasEmbed = bills.some((b) => Object.prototype.hasOwnProperty.call(b, "suppliers"));
  if (hasEmbed) {
    return bills.map((b) => ({
      ...b,
      supplier_name: purchaseBillDisplaySupplierName(b) || b.supplier_name,
    }));
  }

  const ids = [
    ...new Set(bills.map((b) => b.supplier_id).filter((id): id is string => Boolean(id))),
  ];
  if (ids.length === 0) return bills;

  let q = supabase
    .from("suppliers")
    .select("id, supplier_name")
    .eq("organization_id", organizationId)
    .in("id", ids);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw error;

  const nameById = new Map((data || []).map((s) => [s.id, s.supplier_name]));
  return bills.map((b) => ({
    ...b,
    supplier_name:
      (b.supplier_id ? nameById.get(b.supplier_id) : undefined) ?? b.supplier_name,
  }));
}

export type PurchaseBillsDashboardPageResult = {
  bills: PurchaseBillDashboardRow[];
  totalCount: number;
  summary: PurchaseDashboardSummary;
};

export type FetchPurchaseBillsDashboardPageParams = {
  organizationId: string;
  startDate: string;
  endDate: string;
  paymentStatusFilter: string;
  dcFilter: string;
  debouncedSearch: string;
  sortOrder: "asc" | "desc";
  page: number;
  pageSize: number;
  signal?: AbortSignal;
};

const PURCHASE_BILLS_PAGE_RPC_KEY = "ezzy:rpc:get_purchase_bills_dashboard_page";
/** Hung RPC must not keep Purchase Bills on skeleton forever — fall back to client list. */
const PURCHASE_BILLS_PAGE_RPC_TIMEOUT_MS = 12_000;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

function withAbortSignal<T extends { abortSignal: (signal: AbortSignal) => T }>(
  query: T,
  signal?: AbortSignal,
): T {
  return signal ? query.abortSignal(signal) : query;
}

export function isPurchaseBillsPageRpcNotFoundError(
  error: { code?: string; message?: string; status?: number; hint?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.status === 404) return true;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const msg = String(error.message || error.hint || "");
  return /get_purchase_bills_dashboard_page/i.test(msg);
}

/** After one slow answer, the browser list is used for this long, then the fast function again. */
export const PURCHASE_BILLS_PAGE_RPC_SLOW_COOLDOWN_MS = 5 * 60_000;

function isPurchaseBillsPageRpcUnavailable(): boolean {
  try {
    const v = sessionStorage.getItem(PURCHASE_BILLS_PAGE_RPC_KEY);
    if (v === "0") return true;
    // "slow:<until>" — one timed-out answer. It used to switch the function off for the whole
    // session ("0"), so a shop PC left open all day stayed on the slower browser list after a
    // single slow moment.
    if (v?.startsWith("slow:")) return Date.now() < Number(v.slice(5));
    return false;
  } catch {
    return false;
  }
}

function markPurchaseBillsPageRpcSlow(): void {
  try {
    sessionStorage.setItem(
      PURCHASE_BILLS_PAGE_RPC_KEY,
      `slow:${Date.now() + PURCHASE_BILLS_PAGE_RPC_SLOW_COOLDOWN_MS}`,
    );
  } catch {
    // ignore
  }
}

function markPurchaseBillsPageRpcUnavailable(): void {
  try {
    sessionStorage.setItem(PURCHASE_BILLS_PAGE_RPC_KEY, "0");
  } catch {
    // ignore
  }
}

function parseSummary(raw: Record<string, unknown> | null | undefined): PurchaseDashboardSummary {
  return {
    total_count: Number(raw?.total_count ?? 0),
    total_amount: Number(raw?.total_amount ?? 0),
    paid_amount: Number(raw?.paid_amount ?? 0),
    unpaid_amount: Number(raw?.unpaid_amount ?? 0),
    partial_amount: Number(raw?.partial_amount ?? 0),
  };
}

/** Client fallback — mirrors PurchaseBillDashboard list query (uses total_items column). */
async function fetchPurchaseBillsDashboardPageClient(
  params: FetchPurchaseBillsDashboardPageParams,
): Promise<PurchaseBillsDashboardPageResult> {
  const { organizationId, signal } = params;
  throwIfAborted(signal);

  const startIndex = (params.page - 1) * params.pageSize;
  const endIndex = startIndex + params.pageSize - 1;

  let query = supabase
    .from("purchase_bills")
    .select(BILL_LIST_SELECT, { count: "planned" })
    .eq("organization_id", organizationId)
    .is("deleted_at", null);

  const isBarcodeLikeSearch =
    params.debouncedSearch && /^\d{4,}$/.test(params.debouncedSearch.trim());

  if (params.debouncedSearch) {
    const searchStr = params.debouncedSearch.trim();
    const matchingBillIds = await fetchPurchaseBillIdsMatchingLineItems(
      organizationId,
      searchStr,
      {
        startDate: isBarcodeLikeSearch ? undefined : params.startDate,
        endDate: isBarcodeLikeSearch ? undefined : params.endDate,
        skipDate: Boolean(isBarcodeLikeSearch),
      },
    );
    const billTextFilter = await purchaseBillTextSearchFilterForOrg(organizationId, searchStr);

    // Bill text OR line-item hit in one filter: the old id list (every text match + item hits)
    // passed the ~200-id URL limit on common words and the search failed.
    query = query.or(purchaseSearchOrFilter(billTextFilter, matchingBillIds));
  }

  if (params.startDate && !isBarcodeLikeSearch) {
    query = query.gte("bill_date", params.startDate);
  }
  if (params.endDate && !isBarcodeLikeSearch) {
    query = query.lte("bill_date", params.endDate);
  }

  if (params.paymentStatusFilter === "all" || !params.paymentStatusFilter) {
    query = query.or("is_cancelled.is.null,is_cancelled.eq.false");
  } else if (params.paymentStatusFilter === "cancelled") {
    query = query.eq("is_cancelled", true);
  } else if (params.paymentStatusFilter === "all_including_cancelled") {
    // no filter
  } else if (params.paymentStatusFilter === "not_paid") {
    query = query
      .or("is_cancelled.is.null,is_cancelled.eq.false")
      .or("payment_status.is.null,payment_status.eq.unpaid,payment_status.eq.pending");
  } else {
    query = query
      .or("is_cancelled.is.null,is_cancelled.eq.false")
      .eq("payment_status", params.paymentStatusFilter);
  }

  if (params.dcFilter === "dc") {
    query = query.eq("is_dc_purchase", true);
  } else if (params.dcFilter === "gst") {
    query = query.or("is_dc_purchase.is.null,is_dc_purchase.eq.false");
  }

  // Newest/oldest by bill entry date & time (EzzyERP save time), not supplier bill_date
  const sortAsc = params.sortOrder === "asc";
  query = query
    .order("bill_entry_at", { ascending: sortAsc, nullsFirst: false })
    .order("created_at", { ascending: sortAsc, nullsFirst: false })
    .range(startIndex, endIndex);

  const { data, error, count } = await withAbortSignal(query, signal);
  if (error) throw error;

  const bills = await withMasterSupplierNames(
    (data || []) as PurchaseBillDashboardRow[],
    organizationId,
    signal,
  );

  // Do NOT await fetchPurchaseDashboardSummary here — client summary can paginate
  // every bill for period "all" and kept the table skeleton up (same class as the
  // POS Dashboard receipt-crawl hang). KPIs load via a separate summary query.
  // total_count: 0 marks summary invalid so the UI uses billTotalCount until KPIs arrive.
  return {
    bills,
    totalCount: count || 0,
    summary: {
      total_count: 0,
      total_amount: 0,
      paid_amount: 0,
      unpaid_amount: 0,
      partial_amount: 0,
    },
  };
}

async function fetchPurchaseBillsDashboardPageViaRpc(
  params: FetchPurchaseBillsDashboardPageParams,
): Promise<PurchaseBillsDashboardPageResult> {
  throwIfAborted(params.signal);

  const { data, error } = await withAbortSignal(
    (supabase as any).rpc("get_purchase_bills_dashboard_page", {
      p_org_id: params.organizationId,
      p_start_date: params.startDate || null,
      p_end_date: params.endDate || null,
      p_payment_status_filter: params.paymentStatusFilter || "all",
      p_dc_filter: params.dcFilter || "all",
      p_search: params.debouncedSearch.trim() || null,
      p_sort_asc: params.sortOrder === "asc",
      p_offset: (params.page - 1) * params.pageSize,
      p_limit: params.pageSize,
    }),
    params.signal,
  );

  if (error) {
    if (isPurchaseBillsPageRpcNotFoundError(error)) {
      markPurchaseBillsPageRpcUnavailable();
    }
    logIfPermissionDenied("get_purchase_bills_dashboard_page", params.organizationId, error);
    throw error;
  }

  const row = (data || {}) as {
    bills?: PurchaseBillDashboardRow[];
    total_count?: number;
    summary?: Record<string, unknown>;
  };

  const bills = await withMasterSupplierNames(
    row.bills || [],
    params.organizationId,
    params.signal,
  );

  return {
    bills,
    totalCount: Number(row.total_count ?? 0),
    summary: parseSummary(row.summary),
  };
}

export async function fetchPurchaseBillsDashboardPage(
  params: FetchPurchaseBillsDashboardPageParams,
): Promise<PurchaseBillsDashboardPageResult> {
  if (!params.organizationId) {
    return {
      bills: [],
      totalCount: 0,
      summary: {
        total_count: 0,
        total_amount: 0,
        paid_amount: 0,
        unpaid_amount: 0,
        partial_amount: 0,
      },
    };
  }

  if (isPurchaseBillsPageRpcUnavailable()) {
    return fetchPurchaseBillsDashboardPageClient(params);
  }

  const rpcAbort = new AbortController();
  const onParentAbort = () => rpcAbort.abort();
  if (params.signal) {
    if (params.signal.aborted) rpcAbort.abort();
    else params.signal.addEventListener("abort", onParentAbort, { once: true });
  }
  const timeoutId = window.setTimeout(() => rpcAbort.abort(), PURCHASE_BILLS_PAGE_RPC_TIMEOUT_MS);

  try {
    return await fetchPurchaseBillsDashboardPageViaRpc({
      ...params,
      signal: rpcAbort.signal,
    });
  } catch (err) {
    if (isPurchaseBillsPageRpcNotFoundError(err as { code?: string; message?: string })) {
      markPurchaseBillsPageRpcUnavailable();
      return fetchPurchaseBillsDashboardPageClient(params);
    }
    // Timeout / hung RPC — use client list so the table can paint (KPIs load separately).
    if (isAbortError(err) && !params.signal?.aborted) {
      markPurchaseBillsPageRpcSlow();
      return fetchPurchaseBillsDashboardPageClient(params);
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    params.signal?.removeEventListener("abort", onParentAbort);
  }
}
