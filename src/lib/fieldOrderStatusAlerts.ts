/**
 * Field Sales (Dec 2026): the salesman sees where each of his sale orders stands and gets an
 * alert when the shop changes it (Accepted / On hold / Rejected / Cancelled / Invoiced / Delivered).
 *
 * The stage is the same one the Sale Order dashboard shows (saleOrderStage); only "Confirmed"
 * reads "Accepted" here, the word the salesman uses. The app remembers the last stage it showed
 * for each order (per shop + login, on the phone) and alerts on any change after that; the first
 * look on a phone only remembers, so old orders don't ring all at once.
 *
 * 29 Dec 2026 (Tausif): once accepted, the salesman follows the Dispatch steps, not the billing:
 * Accepted → Pending in dispatch → Packing done → Dispatched (Dispatch is the last step, an old
 * Delivered reads Dispatched). Whether the Sale Bill is made shows apart ("Invoice pending").
 * 30 Dec 2026: the last step reads "Completed" (Complete button on Dispatch).
 */
import { saleOrderStage, type SaleOrderStage, type SaleOrderStageRow } from "@/lib/data/saleOrderStage";
import { readSaleOrderAcceptance } from "@/lib/data/saleOrderAcceptance";

/** The Field Sales stage: the Sale Order stage, plus "packed" (Packing done in Dispatch). */
export type FieldOrderStage = SaleOrderStage | "packed";

export type FieldOrderStageRow = SaleOrderStageRow & { dispatch_details?: unknown };

export type FieldOrderStatusRow = FieldOrderStageRow & {
  id: string;
  order_number: string;
  customer_name: string | null;
};

export const FIELD_ORDER_STAGE: Record<FieldOrderStage, { label: string; chip: string; emoji: string; alert?: string }> = {
  pending: { label: "Pending", chip: "bg-amber-100 text-amber-700", emoji: "🕒" },
  confirmed: {
    label: "Pending in dispatch",
    chip: "bg-emerald-100 text-emerald-700",
    emoji: "✅",
    alert: "accepted · pending in dispatch",
  },
  packed: { label: "Packing done", chip: "bg-violet-100 text-violet-700", emoji: "📦" },
  on_hold: { label: "On hold", chip: "bg-slate-200 text-slate-700", emoji: "⏸️" },
  rejected: { label: "Rejected", chip: "bg-red-100 text-red-700", emoji: "❌" },
  partial: { label: "Part billed", chip: "bg-sky-100 text-sky-700", emoji: "🧾" },
  completed: { label: "Completed", chip: "bg-teal-100 text-teal-700", emoji: "🧾" },
  // 30 Dec 2026: Dispatch's last step is "Complete".
  dispatching: { label: "Completed", chip: "bg-blue-600 text-white", emoji: "🏁" },
  delivered: { label: "Delivered", chip: "bg-emerald-600 text-white", emoji: "🚚" },
  invoiced: { label: "Invoiced", chip: "bg-green-600 text-white", emoji: "🧾" },
  cancelled: { label: "Cancelled", chip: "bg-red-500 text-white", emoji: "🚫" },
};

function packedAtOf(details: unknown): string | null {
  const v = (details as Record<string, unknown> | null | undefined)?.packed_at;
  return typeof v === "string" && v ? v : null;
}

export function fieldOrderStage(row: FieldOrderStageRow): FieldOrderStage {
  const base = saleOrderStage(row);
  if (base === "cancelled" || base === "pending" || base === "on_hold" || base === "rejected") return base;
  if (readSaleOrderAcceptance(row) !== "accepted") return base;
  if (row.dispatch_status === "in_process" || row.dispatch_status === "delivered") return "dispatching";
  if (packedAtOf(row.dispatch_details)) return "packed";
  return "confirmed";
}

/** Accepted, not cancelled, and no Sale Bill made from it yet. */
export function fieldInvoicePending(row: FieldOrderStageRow): boolean {
  const stage = fieldOrderStage(row);
  return (stage === "confirmed" || stage === "packed") && String(row.status ?? "pending") === "pending";
}

/** Stages a phone remembered before 29 Dec 2026, read as today's (so they don't ring once). */
const LEGACY_STAGE: Partial<Record<string, FieldOrderStage>> = {
  partial: "confirmed",
  completed: "confirmed",
  invoiced: "confirmed",
  delivered: "dispatching",
};

export type FieldOrderStatusChange = {
  row: FieldOrderStatusRow;
  from: FieldOrderStage;
  to: FieldOrderStage;
};

export type StageSnapshot = Record<string, FieldOrderStage>;

/**
 * Compares the orders with the stages last shown. Orders never seen before are remembered
 * without an alert (a new order the salesman just took, or the first look on this phone).
 */
export function diffOrderStages(
  previous: StageSnapshot | null,
  rows: readonly FieldOrderStatusRow[],
): { changes: FieldOrderStatusChange[]; next: StageSnapshot } {
  const next: StageSnapshot = {};
  const changes: FieldOrderStatusChange[] = [];
  for (const row of rows) {
    const to = fieldOrderStage(row);
    next[row.id] = to;
    const saved = previous?.[row.id];
    const from = saved ? LEGACY_STAGE[saved] ?? saved : undefined;
    if (from && from !== to) changes.push({ row, from, to });
  }
  return { changes, next };
}

export function orderStatusAlertTitle(c: FieldOrderStatusChange): string {
  const s = FIELD_ORDER_STAGE[c.to];
  return `${s.emoji} Order ${c.row.order_number} ${s.alert ?? s.label.toLowerCase()}`;
}

export function orderStatusAlertBody(c: FieldOrderStatusChange): string {
  const who = (c.row.customer_name || "").trim();
  const was = (FIELD_ORDER_STAGE[c.from] ?? FIELD_ORDER_STAGE.pending).label;
  return `${who ? `${who} · ` : ""}was ${was}, now ${FIELD_ORDER_STAGE[c.to].label}`;
}

const snapshotKey = (orgId: string, userId: string) => `fs-order-stages:${orgId}:${userId}`;

export function loadStageSnapshot(orgId: string, userId: string): StageSnapshot | null {
  try {
    const raw = localStorage.getItem(snapshotKey(orgId, userId));
    if (!raw) return null;
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as StageSnapshot) : null;
  } catch {
    return null;
  }
}

export function saveStageSnapshot(orgId: string, userId: string, snap: StageSnapshot): void {
  try {
    localStorage.setItem(snapshotKey(orgId, userId), JSON.stringify(snap));
  } catch {
    /* storage full / private mode */
  }
}

/** A stable positive int for the phone notification id (separate range from task reminders). */
export function orderAlertNotificationId(orderId: string, stage: FieldOrderStage): number {
  let h = 7;
  for (const ch of `${orderId}:${stage}`) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return 1_500_000_000 + (Math.abs(h) % 500_000_000);
}
