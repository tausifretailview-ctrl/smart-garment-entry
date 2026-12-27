import { fetchAllRows, type RangeQuery } from "@/lib/data/fetchInIdBatches";
import { coalesceRefresh } from "@/utils/coalesceRefresh";
import type { QueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { invalidateOrgLedgerReferenceData } from "@/hooks/useOrgLedgerReferenceData";
import {
  type CustomerAccountFacets,
} from "@/utils/customerAccountFacets";

export type CustomerFinancialSnapshot = {
  /** Signed net receivable (= net_position). Legacy name kept for backward compat. */
  outstandingDr: number;
  advanceAvailable: number;
  cnAvailableTotal: number;
  cnPendingCount: number;
  /** Invoice + OB outstanding before netting unused advance (SQL facet). */
  grossOutstandingDr: number;
  /** Economic net receivable (= outstandingDr). */
  netPosition: number;
};

export const CUSTOMER_FINANCIAL_SNAPSHOT_QUERY_KEY = "customer-financial-snapshot";

const EMPTY_SNAPSHOT: CustomerFinancialSnapshot = {
  outstandingDr: 0,
  advanceAvailable: 0,
  cnAvailableTotal: 0,
  cnPendingCount: 0,
  grossOutstandingDr: 0,
  netPosition: 0,
};

/**
 * Smaller chunks keep each RPC call under the Supabase statement_timeout (8s for
 * authenticated). The per-customer reconcile_customer_balance is heavy on orgs
 * with many vouchers/sales; 10 keeps us safe while still amortising round-trips.
 */
const SNAPSHOT_BATCH_CHUNK = 10;
/** Batch calls sent at the same time. */
const SNAPSHOT_PARALLEL_CHUNKS = 3;

/**
 * Above this many ids, one set-based get_customer_financial_snapshot_all call beats
 * the per-customer batch (10 ids per ~1.7s call). pg_stat_statements 2026-10-10:
 * the batch was the top DB cost (20k calls, 8s max) from whole-org lists.
 */
export const SNAPSHOT_ORG_WIDE_MIN_IDS = 50;

/**
 * Customers that may have a non-zero financial position (sales, advances, returns,
 * adjustments, vouchers, or non-zero opening balance).
 * Used to skip snapshot RPCs for customers with no possible balance activity.
 */
export async function fetchCustomersWithFinancialActivity(
  organizationId: string,
  client: SupabaseClient = supabase,
): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!organizationId) return ids;

  // Every row, past the server's 1,000-row limit: a customer missing here disappears from
  // Outstanding and from the payment picker's fallback list.
  type IdRow = { customer_id?: string | null; reference_id?: string | null; id?: string | null };
  const all = (build: () => unknown) => fetchAllRows<IdRow>(build as () => RangeQuery<IdRow>);
  const lists = await Promise.all([
    all(() =>
      client
        .from("sales")
        .select("customer_id")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .not("customer_id", "is", null)
        .order("id"),
    ),
    all(() =>
      client
        .from("customer_advances")
        .select("customer_id")
        .eq("organization_id", organizationId)
        .not("customer_id", "is", null)
        .order("id"),
    ),
    all(() =>
      client
        .from("sale_returns")
        .select("customer_id")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .not("customer_id", "is", null)
        .order("id"),
    ),
    all(() =>
      client
        .from("customer_balance_adjustments")
        .select("customer_id")
        .eq("organization_id", organizationId)
        .not("customer_id", "is", null)
        .order("id"),
    ),
    all(() =>
      client
        .from("voucher_entries")
        .select("reference_id")
        .eq("organization_id", organizationId)
        .eq("reference_type", "customer")
        .not("reference_id", "is", null)
        .order("id"),
    ),
    all(() =>
      client
        .from("customers")
        .select("id")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .neq("opening_balance", 0)
        .order("id"),
    ),
  ]);
  for (const row of lists.flat()) {
    const id = row.customer_id || row.reference_id || row.id;
    if (id) ids.add(id);
  }

  return ids;
}

/** @deprecated Use fetchCustomersWithFinancialActivity — narrower pre-filter. */
export async function fetchCustomerIdsWithFinancialRecords(
  organizationId: string,
  client: SupabaseClient = supabase,
): Promise<Set<string>> {
  return fetchCustomersWithFinancialActivity(organizationId, client);
}

function normalizeRow(row: {
  outstanding_dr?: number | null;
  advance_available?: number | null;
  cn_available_total?: number | null;
  cn_pending_count?: number | null;
  gross_outstanding_dr?: number | null;
  net_position?: number | null;
}): CustomerFinancialSnapshot {
  const outstandingDr = Math.round(Number(row.outstanding_dr ?? 0));
  const advanceAvailable = Math.round(Number(row.advance_available ?? 0) * 100) / 100;
  const signedNet =
    row.net_position != null && !Number.isNaN(Number(row.net_position))
      ? Math.round(Number(row.net_position))
      : outstandingDr;
  const grossFromSql =
    row.gross_outstanding_dr != null && !Number.isNaN(Number(row.gross_outstanding_dr))
      ? Math.round(Number(row.gross_outstanding_dr))
      : null;
  const grossOutstandingDr =
    grossFromSql ??
    Math.round(signedNet + Math.max(0, advanceAvailable));

  return {
    outstandingDr: signedNet,
    advanceAvailable,
    cnAvailableTotal: Math.round(Number(row.cn_available_total ?? 0) * 100) / 100,
    cnPendingCount: Math.max(0, Math.floor(Number(row.cn_pending_count ?? 0))),
    grossOutstandingDr,
    netPosition: signedNet,
  };
}

/**
 * Map SQL snapshot rows to UI facets.
 * Prefers explicit gross_outstanding_dr / net_position when migration 20260822183000 is live;
 * otherwise recovers gross from signed net + advance (pre-migration RPCs).
 */
export function accountFacetsFromFinancialSnapshot(
  snap: CustomerFinancialSnapshot,
): CustomerAccountFacets {
  return {
    outstanding: snap.grossOutstandingDr,
    unusedAdvance: Math.max(0, Math.round(snap.advanceAvailable)),
    netPosition: snap.netPosition,
  };
}

/**
 * Shop rule (owner decision, 12 Nov 2026): a customer's balance is the bills still unpaid; an
 * unused advance is shown beside it, never subtracted. Use this pair wherever a balance is shown
 * or sent to the customer (WhatsApp, prints, lists).
 */
export function snapshotBillsDueAndAdvance(
  snap: Pick<CustomerFinancialSnapshot, "grossOutstandingDr" | "advanceAvailable"> | null | undefined,
): { billsDue: number; advance: number } {
  return {
    billsDue: Math.round(Number(snap?.grossOutstandingDr) || 0),
    advance: Math.max(0, Math.round(Number(snap?.advanceAvailable) || 0)),
  };
}

/** Gross invoice + OB outstanding (unused advance not subtracted). */
export function grossOutstandingFromFinancialSnapshot(
  snap: CustomerFinancialSnapshot,
): number {
  return snap.grossOutstandingDr;
}

/**
 * Signed net receivable from SQL reconcile (same as Customer Ledger / party balances).
 * Use for balance adjustments — not gross invoiced or unaudited JS-only totals.
 */
export async function fetchAuthoritativeCustomerSignedOutstanding(
  client: SupabaseClient,
  organizationId: string,
  customerId: string,
): Promise<number> {
  const snap = await fetchCustomerFinancialSnapshot(client, organizationId, customerId);
  return Math.round(snap.outstandingDr);
}

/**
 * Single source of truth for customer headline numbers (live SQL RPC).
 */
export async function fetchCustomerFinancialSnapshot(
  client: SupabaseClient,
  organizationId: string,
  customerId: string,
): Promise<CustomerFinancialSnapshot> {
  if (!organizationId || !customerId) return { ...EMPTY_SNAPSHOT };

  try {
    const { data, error } = await (client.rpc as any)("get_customer_financial_snapshot", {
      p_customer_id: customerId,
      p_organization_id: organizationId,
    });

    if (error) {
      console.warn("[customerFinancialSnapshot] single fetch failed", error);
      return { ...EMPTY_SNAPSHOT };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return { ...EMPTY_SNAPSHOT };
    return normalizeRow(row);
  } catch (err) {
    console.warn("[customerFinancialSnapshot] single fetch threw", err);
    return { ...EMPTY_SNAPSHOT };
  }
}

/**
 * Batch snapshot for customer pickers (POS, master list, mobile).
 */
export async function fetchCustomerFinancialSnapshotMap(
  organizationId: string,
  customerIds: string[],
  client: SupabaseClient = supabase,
): Promise<Map<string, CustomerFinancialSnapshot>> {
  const map = new Map<string, CustomerFinancialSnapshot>();
  const unique = [...new Set(customerIds.filter(Boolean))];
  if (!organizationId || unique.length === 0) return map;

  let pending = unique;
  if (unique.length >= SNAPSHOT_ORG_WIDE_MIN_IDS) {
    const orgMap = await fetchOrganizationFinancialSnapshotMap(organizationId, client);
    for (const id of unique) {
      const snap = orgMap.get(id);
      if (snap) map.set(id, snap);
    }
    // Ids the org-wide call did not return (RPC missing, a failed page, deleted
    // customer) go through the per-customer batch as before.
    pending = unique.filter((id) => !map.has(id));
  }

  try {
    const chunks: string[][] = [];
    for (let i = 0; i < pending.length; i += SNAPSHOT_BATCH_CHUNK) {
      chunks.push(pending.slice(i, i + SNAPSHOT_BATCH_CHUNK));
    }
    // A few chunks at a time, not one after another: a 20-customer picker waited for two 0.3 s
    // calls in a row (27 Dec 2026).
    const runChunk = async (chunk: string[]) => {
      try {
        const { data, error } = await (client.rpc as any)("get_customer_financial_snapshot_batch", {
          p_organization_id: organizationId,
          p_customer_ids: chunk,
        });
        if (error) throw error;

        for (const row of (data || []) as Array<{
          customer_id: string;
          outstanding_dr?: number | null;
          advance_available?: number | null;
          cn_available_total?: number | null;
          cn_pending_count?: number | null;
          gross_outstanding_dr?: number | null;
          net_position?: number | null;
        }>) {
          if (!row?.customer_id) continue;
          map.set(row.customer_id, normalizeRow(row));
        }
      } catch (err) {
        console.warn("customer financial snapshot chunk failed (treated as empty):", err);
      }
    };
    for (let i = 0; i < chunks.length; i += SNAPSHOT_PARALLEL_CHUNKS) {
      await Promise.all(chunks.slice(i, i + SNAPSHOT_PARALLEL_CHUNKS).map(runChunk));
    }
  } catch (err) {
    console.error("[customerFinancialSnapshot] batch map fetch failed", err);
  }

  for (const id of unique) {
    if (!map.has(id)) map.set(id, { ...EMPTY_SNAPSHOT });
  }

  return map instanceof Map ? map : new Map();
}

/**
 * Whole-org snapshot map (set-based RPC). Preferred for Customer Balances list alignment.
 * Returns empty map when RPC is unavailable — callers should batch-fallback.
 */
export async function fetchOrganizationFinancialSnapshotMap(
  organizationId: string,
  client: SupabaseClient = supabase,
): Promise<Map<string, CustomerFinancialSnapshot>> {
  const map = new Map<string, CustomerFinancialSnapshot>();
  if (!organizationId) return map;

  const PAGE = 1000;
  try {
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await (client.rpc as any)("get_customer_financial_snapshot_all", {
        p_organization_id: organizationId,
      }).range(offset, offset + PAGE - 1);
      if (error) throw error;

      const rows = (data || []) as Array<{
        customer_id: string;
        outstanding_dr?: number | null;
        advance_available?: number | null;
        cn_available_total?: number | null;
        cn_pending_count?: number | null;
        gross_outstanding_dr?: number | null;
        net_position?: number | null;
      }>;

      for (const row of rows) {
        if (!row?.customer_id) continue;
        map.set(row.customer_id, normalizeRow(row));
      }

      if (rows.length < PAGE) break;
    }
  } catch (err) {
    console.warn("[customerFinancialSnapshot] snapshot_all fetch failed", err);
  }

  return map;
}

export type OrganizationCustomerAccountTotals = {
  customerCount: number;
  customersWithOutstanding: number;
  customersWithAdvance: number;
  customersWithCn: number;
  totalOutstandingDr: number;
  totalAdvanceAvailable: number;
  totalCnAvailable: number;
  totalCnPendingCount: number;
};

/**
 * Sum snapshot metrics across all customers (matches Customer Ledger / Accounts totals).
 */
export async function fetchOrganizationCustomerAccountTotals(
  organizationId: string,
  client: SupabaseClient = supabase,
): Promise<OrganizationCustomerAccountTotals> {
  const empty: OrganizationCustomerAccountTotals = {
    customerCount: 0,
    customersWithOutstanding: 0,
    customersWithAdvance: 0,
    customersWithCn: 0,
    totalOutstandingDr: 0,
    totalAdvanceAvailable: 0,
    totalCnAvailable: 0,
    totalCnPendingCount: 0,
  };
  if (!organizationId) return empty;

  // Every customer: the server gives 1,000 rows per request, and a shop has more customers.
  const customers = await fetchAllRows<{ id: string }>(() =>
    client
      .from("customers")
      .select("id")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("id"),
  );

  const ids = (customers || []).map((c: { id: string }) => c.id).filter(Boolean);
  if (ids.length === 0) return empty;

  // Phase 1c: set-based whole-org RPC (proven equivalent, ~80x faster than per-customer batch)
  const orgMap = await fetchOrganizationFinancialSnapshotMap(organizationId, client);
  const idSet = new Set(ids);

  const totals = { ...empty, customerCount: ids.length };
  for (const [cid, snap] of orgMap) {
    if (!idSet.has(cid)) continue;
    if (snap.outstandingDr > 0) totals.customersWithOutstanding += 1;
    if (snap.advanceAvailable > 0.009) totals.customersWithAdvance += 1;
    if (snap.cnAvailableTotal > 0.009) totals.customersWithCn += 1;
    totals.totalOutstandingDr += snap.outstandingDr;
    totals.totalAdvanceAvailable += snap.advanceAvailable;
    totals.totalCnAvailable += snap.cnAvailableTotal;
    totals.totalCnPendingCount += snap.cnPendingCount;
  }

  totals.totalOutstandingDr = Math.round(totals.totalOutstandingDr);
  totals.totalAdvanceAvailable = Math.round(totals.totalAdvanceAvailable * 100) / 100;
  totals.totalCnAvailable = Math.round(totals.totalCnAvailable * 100) / 100;

  return totals;
}

export function formatSnapshotInr(n: number, fractionDigits = 2): string {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(Math.abs(n));
}

/** Invalidate snapshot queries after any sale, receipt, SR, CN, or advance write. */
export function invalidateCustomerFinancialSnapshot(
  queryClient: QueryClient,
  organizationId?: string | null,
  customerId?: string | null,
) {
  // Asked for by the save, the deferred sales refresh and the live listener; the first runs at
  // once, repeats inside a short window become one more run (see coalesceRefresh).
  coalesceRefresh(queryClient, `customer-snapshot:${organizationId ?? ""}:${customerId ?? ""}`, () =>
    runCustomerFinancialSnapshotInvalidation(queryClient, organizationId, customerId),
  );
}

function runCustomerFinancialSnapshotInvalidation(
  queryClient: QueryClient,
  organizationId?: string | null,
  customerId?: string | null,
) {
  void queryClient.invalidateQueries({
    queryKey: [CUSTOMER_FINANCIAL_SNAPSHOT_QUERY_KEY],
  });
  if (organizationId) {
    invalidateOrgLedgerReferenceData(queryClient, organizationId);
    void queryClient.invalidateQueries({
      queryKey: [CUSTOMER_FINANCIAL_SNAPSHOT_QUERY_KEY, "org-totals", organizationId],
    });
    void queryClient.invalidateQueries({
      queryKey: [CUSTOMER_FINANCIAL_SNAPSHOT_QUERY_KEY, organizationId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["customer-balances-search", organizationId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["customer-party-balances", organizationId],
    });
  }
  if (organizationId && customerId) {
    void queryClient.invalidateQueries({
      queryKey: [CUSTOMER_FINANCIAL_SNAPSHOT_QUERY_KEY, organizationId, customerId],
    });
  }
  void queryClient.invalidateQueries({ queryKey: ["customer-balance"] });
  void queryClient.invalidateQueries({
    queryKey: [CUSTOMER_FINANCIAL_SNAPSHOT_QUERY_KEY, "balance-hook"],
  });
  void queryClient.invalidateQueries({ queryKey: ["customer-advances"] });
  void queryClient.invalidateQueries({ queryKey: ["customer-advances-search"] });
  void queryClient.invalidateQueries({ queryKey: ["customer-credit-notes-search"] });
  void queryClient.invalidateQueries({ queryKey: ["cn-adjust-return-meta"] });
  void queryClient.invalidateQueries({ queryKey: ["salesman-outstanding"] });
}
