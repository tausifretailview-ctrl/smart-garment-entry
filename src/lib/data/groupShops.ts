/**
 * Owner of several shops (separate organizations, the same admin login — the "sibling shops" of
 * Stock Transfer and shop chat, get_sibling_shops):
 *  - All Shops dashboard: each shop's sales, purchases, cash, dues and stock side by side, from
 *    the same figures as each shop's own dashboard (get_erp_dashboard_stats, net of S/R credit).
 *  - Stock transfer alerts: transfers waiting to be accepted (menu badge, Stock Transfer cards,
 *    All Shops column) and transfers sent but not accepted yet (in transit).
 * Read only; no SQL needed.
 */
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

/** `name`: what the app shows (short name when set); `fullName`: the registered name. */
export type GroupShop = { id: string; name: string; slug: string; fullName?: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated types lack these RPCs / columns
type Db = { from: (t: string) => any; rpc: (fn: string, args?: Record<string, unknown>) => any };

/** This shop first, then every other shop where this login is admin (alphabetical). */
export async function fetchGroupShops(db: Db, current: GroupShop): Promise<GroupShop[]> {
  const { data, error } = await db.rpc("get_sibling_shops", { p_organization_id: current.id });
  if (error) return [current];
  const others = ((data ?? []) as GroupShop[]).filter((s) => s.id && s.id !== current.id);
  return [current, ...others];
}

export type ShopStats = {
  total_sales: number;
  invoice_count: number;
  sale_return_total: number;
  total_purchase: number;
  purchase_count: number;
  cash_collection: number;
  total_receivables: number;
  total_stock_value: number;
  total_stock_qty: number;
};

export const SHOP_STAT_KEYS: ReadonlyArray<keyof ShopStats> = [
  "total_sales",
  "invoice_count",
  "sale_return_total",
  "total_purchase",
  "purchase_count",
  "cash_collection",
  "total_receivables",
  "total_stock_value",
  "total_stock_qty",
];

export function toShopStats(raw: unknown): ShopStats {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out = {} as ShopStats;
  for (const k of SHOP_STAT_KEYS) out[k] = Number(r[k]) || 0;
  return out;
}

export function sumShopStats(rows: ReadonlyArray<ShopStats | null | undefined>): ShopStats {
  const out = toShopStats(null);
  for (const r of rows) if (r) for (const k of SHOP_STAT_KEYS) out[k] += r[k];
  return out;
}

export type GroupPeriod = "today" | "yesterday" | "month" | "last_month";
export const GROUP_PERIODS: ReadonlyArray<{ id: GroupPeriod; label: string }> = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "month", label: "This month" },
  { id: "last_month", label: "Last month" },
];

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** From / to (yyyy-mm-dd, local days) of a period. */
export function groupPeriodRange(period: GroupPeriod, now: Date): { from: string; to: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  if (period === "yesterday") {
    const d = new Date(y, m, now.getDate() - 1);
    return { from: ymd(d), to: ymd(d) };
  }
  if (period === "month") return { from: ymd(new Date(y, m, 1)), to: ymd(now) };
  if (period === "last_month") return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
  return { from: ymd(now), to: ymd(now) };
}

// --- Stock transfer alerts ----------------------------------------------------------------------

export type PendingTransferRow = {
  id: string;
  from_organization_id: string;
  to_organization_id: string;
  total_qty: number | null;
  total_value: number | null;
};

export type TransferPipelinePart = { count: number; qty: number; value: number };
export type TransferPipeline = { toAccept: TransferPipelinePart; inTransit: TransferPipelinePart };

/** Waiting transfers of a shop: to accept (sent to it) and in transit (it sent, not accepted yet). */
export function summarizePendingTransfers(rows: readonly PendingTransferRow[], orgId: string): TransferPipeline {
  const part = (): TransferPipelinePart => ({ count: 0, qty: 0, value: 0 });
  const out = { toAccept: part(), inTransit: part() };
  for (const r of rows) {
    const p = r.to_organization_id === orgId ? out.toAccept : r.from_organization_id === orgId ? out.inTransit : null;
    if (!p) continue;
    p.count += 1;
    p.qty += Number(r.total_qty) || 0;
    p.value += Number(r.total_value) || 0;
  }
  return out;
}

const PENDING_COLS = "id, from_organization_id, to_organization_id, total_qty, total_value";

/** Every waiting transfer to or from this shop. */
export async function fetchPendingTransfers(db: Db, orgId: string): Promise<PendingTransferRow[]> {
  const { data, error } = await db
    .from("stock_transfers")
    .select(PENDING_COLS)
    .or(`from_organization_id.eq.${orgId},to_organization_id.eq.${orgId}`)
    .eq("status", "pending")
    .order("transfer_date", { ascending: false })
    .limit(1000);
  if (error) return [];
  return (data ?? []) as PendingTransferRow[];
}

/** Transfers waiting for this shop to accept (menu badge). 0 when transfers are not set up. */
export async function countTransfersToAccept(db: Db, orgId: string): Promise<number> {
  const { count, error } = await db
    .from("stock_transfers")
    .select("id", { count: "exact", head: true })
    .eq("to_organization_id", orgId)
    .eq("status", "pending");
  if (error) return 0;
  return count ?? 0;
}

/** "2 to accept · 1 in transit" ("" when nothing waits). */
export function transfersWaitingText(t: TransferPipeline | undefined): string {
  if (!t) return "";
  return [t.toAccept.count > 0 ? `${t.toAccept.count} to accept` : "", t.inTransit.count > 0 ? `${t.inTransit.count} in transit` : ""]
    .filter(Boolean)
    .join(" · ");
}

/** Waiting transfers of several shops (All Shops), each shop's own summary. */
export async function fetchPipelineByShop(db: Db, shopIds: readonly string[]): Promise<Record<string, TransferPipeline>> {
  const [incoming, outgoing] = await Promise.all(
    (["to_organization_id", "from_organization_id"] as const).map((col) =>
      fetchInIdBatches<PendingTransferRow>(shopIds, (batch) =>
        db.from("stock_transfers").select(PENDING_COLS).in(col, batch).eq("status", "pending").order("id"),
      ).catch(() => [] as PendingTransferRow[]),
    ),
  );
  const seen = new Set<string>();
  const rows = [...incoming, ...outgoing].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  return Object.fromEntries(shopIds.map((id) => [id, summarizePendingTransfers(rows, id)]));
}
