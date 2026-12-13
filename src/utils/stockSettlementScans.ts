import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { supabase } from "@/integrations/supabase/client";

export const settlementSessionStorageKey = (orgId: string) =>
  `stock-settlement-session-v1-${orgId}`;

export interface StockSettlementScanRow {
  id: string;
  organization_id: string;
  settlement_session_id: string;
  variant_id: string;
  barcode: string | null;
  counted_qty: number;
  system_qty: number;
  scanned_by: string | null;
  scanned_at: string;
  settled: boolean;
  created_at: string | null;
}

export interface OpenSettlementScanInfo {
  variant_id: string;
  barcode: string | null;
  counted_qty: number;
  system_qty: number;
  scanned_at: string;
  scanned_by: string | null;
  settlement_session_id: string;
}

export async function fetchLatestOpenSessionId(orgId: string): Promise<string | null> {
  const { data, error } = await (supabase as any)
    .from("stock_settlement_scans")
    .select("settlement_session_id, scanned_at")
    .eq("organization_id", orgId)
    .eq("settled", false)
    .order("scanned_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("fetchLatestOpenSessionId:", error);
    return null;
  }
  return data?.settlement_session_id ?? null;
}

export async function fetchOpenScansForSession(
  orgId: string,
  sessionId: string,
): Promise<StockSettlementScanRow[]> {
  const { data, error } = await (supabase as any)
    .from("stock_settlement_scans")
    .select("*")
    .eq("organization_id", orgId)
    .eq("settlement_session_id", sessionId)
    .eq("settled", false);

  if (error) {
    console.error("fetchOpenScansForSession:", error);
    return [];
  }
  return (data || []) as StockSettlementScanRow[];
}

export async function fetchOpenScansByVariantIds(
  orgId: string,
  variantIds: string[],
): Promise<Map<string, OpenSettlementScanInfo>> {
  const uniqueIds = [...new Set(variantIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();

  const { data, error } = await (supabase as any)
    .from("stock_settlement_scans")
    .select(
      "variant_id, barcode, counted_qty, system_qty, scanned_at, scanned_by, settlement_session_id",
    )
    .eq("organization_id", orgId)
    .eq("settled", false)
    .in("variant_id", uniqueIds);

  if (error) {
    console.error("fetchOpenScansByVariantIds:", error);
    return new Map();
  }

  const map = new Map<string, OpenSettlementScanInfo>();
  for (const row of data || []) {
    const existing = map.get(row.variant_id);
    if (!existing || new Date(row.scanned_at) > new Date(existing.scanned_at)) {
      map.set(row.variant_id, row as OpenSettlementScanInfo);
    }
  }
  return map;
}

export async function fetchAllOpenSettlementVariantIds(orgId: string): Promise<Set<string>> {
  // Every open scan, page by page. One request returns at most 1,000 rows: in a full stock
  // count with more open scans, the items past that were not locked and could be sold.
  try {
    const rows = await fetchAllRows<{ id: string; variant_id: string }>(() =>
      (supabase as any)
        .from("stock_settlement_scans")
        .select("id, variant_id")
        .eq("organization_id", orgId)
        .eq("settled", false)
        .order("id"),
    );
    return new Set(rows.map((r) => r.variant_id));
  } catch (error) {
    console.error("fetchAllOpenSettlementVariantIds:", error);
    return new Set();
  }
}

export async function fetchSettlementScanLog(
  orgId: string,
  limit = 500,
): Promise<StockSettlementScanRow[]> {
  // Supabase returns at most 1000 rows per request, so read in pages.
  const PAGE = 1000;
  const rows: StockSettlementScanRow[] = [];
  for (let from = 0; from < limit; from += PAGE) {
    const to = Math.min(from + PAGE, limit) - 1;
    const { data, error } = await (supabase as any)
      .from("stock_settlement_scans")
      .select("*")
      .eq("organization_id", orgId)
      .order("scanned_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to);

    if (error) {
      console.error("fetchSettlementScanLog:", error);
      return rows;
    }
    rows.push(...((data || []) as StockSettlementScanRow[]));
    if (!data || data.length < to - from + 1) break;
  }
  return rows;
}

/** Every scan row of one settlement session (all pages, no row cap). */
export async function fetchAllScansForSession(
  orgId: string,
  sessionId: string,
): Promise<StockSettlementScanRow[]> {
  const PAGE = 1000;
  const rows: StockSettlementScanRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await (supabase as any)
      .from("stock_settlement_scans")
      .select("*")
      .eq("organization_id", orgId)
      .eq("settlement_session_id", sessionId)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...((data || []) as StockSettlementScanRow[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

export async function upsertSettlementScan(params: {
  organizationId: string;
  sessionId: string;
  variantId: string;
  barcode?: string | null;
  countedQty: number;
  systemQty: number;
  scannedBy: string;
}): Promise<void> {
  const { error } = await (supabase as any)
    .from("stock_settlement_scans")
    .upsert(
      {
        organization_id: params.organizationId,
        settlement_session_id: params.sessionId,
        variant_id: params.variantId,
        barcode: params.barcode ?? null,
        counted_qty: params.countedQty,
        system_qty: params.systemQty,
        scanned_by: params.scannedBy,
        scanned_at: new Date().toISOString(),
        settled: false,
      },
      { onConflict: "settlement_session_id,variant_id" },
    );

  if (error) throw error;
}

/**
 * Save many scans at once (file import). Sends batches of 500 rows, retrying a
 * failed batch up to 3 times, and returns the variant ids that could not be saved.
 */
export async function upsertSettlementScansBulk(
  params: {
    organizationId: string;
    sessionId: string;
    scannedBy: string;
    rows: { variantId: string; barcode?: string | null; countedQty: number; systemQty: number }[];
  },
  onProgress?: (saved: number, total: number) => void,
): Promise<{ saved: number; failedVariantIds: string[]; lastError?: string }> {
  const BATCH = 500;
  const now = new Date().toISOString();
  let saved = 0;
  const failedVariantIds: string[] = [];
  let lastError: string | undefined;
  for (let i = 0; i < params.rows.length; i += BATCH) {
    const chunk = params.rows.slice(i, i + BATCH);
    const payload = chunk.map((r) => ({
      organization_id: params.organizationId,
      settlement_session_id: params.sessionId,
      variant_id: r.variantId,
      barcode: r.barcode ?? null,
      counted_qty: r.countedQty,
      system_qty: r.systemQty,
      scanned_by: params.scannedBy,
      scanned_at: now,
      settled: false,
    }));
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      if (attempt > 0) await new Promise((res) => setTimeout(res, 800 * attempt));
      const { error } = await (supabase as any)
        .from("stock_settlement_scans")
        .upsert(payload, { onConflict: "settlement_session_id,variant_id" });
      if (!error) ok = true;
      else lastError = error.message;
    }
    if (ok) saved += chunk.length;
    else failedVariantIds.push(...chunk.map((r) => r.variantId));
    onProgress?.(saved, params.rows.length);
  }
  return { saved, failedVariantIds, lastError };
}

/** Delete a single OPEN (unsettled) scan for a variant in a session. */
export async function deleteSettlementScan(params: {
  organizationId: string;
  sessionId: string;
  variantId: string;
}): Promise<void> {
  const { error } = await (supabase as any)
    .from("stock_settlement_scans")
    .delete()
    .eq("organization_id", params.organizationId)
    .eq("settlement_session_id", params.sessionId)
    .eq("variant_id", params.variantId)
    .eq("settled", false);

  if (error) throw error;
}

/** Delete ALL open (unsettled) scans for a session — used by "Clear All Scans". */
export async function deleteAllOpenScansForSession(params: {
  organizationId: string;
  sessionId: string;
}): Promise<void> {
  const { error } = await (supabase as any)
    .from("stock_settlement_scans")
    .delete()
    .eq("organization_id", params.organizationId)
    .eq("settlement_session_id", params.sessionId)
    .eq("settled", false);

  if (error) throw error;
}

export async function settleStockSession(
  organizationId: string,
  sessionId: string,
  note?: string,
): Promise<{ settled_count: number; changed_count?: number; session_id: string }> {
  const { data, error } = await (supabase as any).rpc("settle_stock_session", {
    p_organization_id: organizationId,
    p_session_id: sessionId,
    p_note: note?.trim() || null,
  });

  if (error) throw error;
  return data as { settled_count: number; changed_count?: number; session_id: string };
}

export interface StockSettlementZeroRun {
  id: string;
  organization_id: string;
  settlement_session_id: string;
  variant_count: number;
  total_units: number;
  cost_value: number;
  excluded_variant_ids: string[] | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  reversed_at: string | null;
  reversed_by: string | null;
}

export interface ZeroUnscannedResult {
  already_applied: boolean;
  run_id: string;
  session_id: string;
  variant_count: number;
  total_units: number;
  cost_value: number;
}

export interface ReverseUnscannedResult {
  already_reversed: boolean;
  run_id: string;
  session_id: string;
  restored_count: number;
  total_units?: number;
  cost_value?: number;
}

/** Variant IDs that have any scan row for the session (settled or open). */
export function scannedVariantIdsForSession(
  scans: StockSettlementScanRow[],
  sessionId: string,
): Set<string> {
  const ids = new Set<string>();
  for (const row of scans) {
    if (row.settlement_session_id === sessionId) ids.add(row.variant_id);
  }
  return ids;
}

export async function fetchZeroRunForSession(
  orgId: string,
  sessionId: string,
): Promise<StockSettlementZeroRun | null> {
  const { data, error } = await (supabase as any)
    .from("stock_settlement_zero_runs")
    .select("*")
    .eq("organization_id", orgId)
    .eq("settlement_session_id", sessionId)
    .is("reversed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("fetchZeroRunForSession:", error);
    return null;
  }
  return (data as StockSettlementZeroRun) ?? null;
}

export async function fetchLatestZeroRunForOrg(
  orgId: string,
): Promise<StockSettlementZeroRun | null> {
  const { data, error } = await (supabase as any)
    .from("stock_settlement_zero_runs")
    .select("*")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("fetchLatestZeroRunForOrg:", error);
    return null;
  }
  return (data as StockSettlementZeroRun) ?? null;
}

export async function zeroUnscannedStockSettlement(params: {
  organizationId: string;
  sessionId: string;
  excludeVariantIds?: string[];
  expectedCount: number;
  note?: string;
}): Promise<ZeroUnscannedResult> {
  const { data, error } = await (supabase as any).rpc("zero_unscanned_stock_settlement", {
    p_organization_id: params.organizationId,
    p_session_id: params.sessionId,
    p_exclude_variant_ids: params.excludeVariantIds ?? [],
    p_confirm_token: "ZERO",
    p_expected_count: params.expectedCount,
    p_note: params.note?.trim() || null,
  });

  if (error) throw error;
  return data as ZeroUnscannedResult;
}

export async function reverseUnscannedStockSettlement(
  organizationId: string,
  runId: string,
): Promise<ReverseUnscannedResult> {
  const { data, error } = await (supabase as any).rpc("reverse_unscanned_stock_settlement", {
    p_organization_id: organizationId,
    p_run_id: runId,
  });

  if (error) throw error;
  return data as ReverseUnscannedResult;
}

export function resolveScannerLabel(
  scannedBy: string | null,
  currentUserId: string | undefined,
  currentUserEmail: string | undefined,
): string {
  if (!scannedBy) return "Unknown";
  if (currentUserId && scannedBy === currentUserId) {
    return currentUserEmail || "You";
  }
  return "Staff";
}
