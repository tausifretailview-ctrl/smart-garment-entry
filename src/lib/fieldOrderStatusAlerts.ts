/**
 * Field Sales (Dec 2026): the salesman sees where each of his sale orders stands and gets an
 * alert when the shop changes it (Accepted / On hold / Rejected / Cancelled / Invoiced / Delivered).
 *
 * The stage is the same one the Sale Order dashboard shows (saleOrderStage); only "Confirmed"
 * reads "Accepted" here, the word the salesman uses. The app remembers the last stage it showed
 * for each order (per shop + login, on the phone) and alerts on any change after that; the first
 * look on a phone only remembers, so old orders don't ring all at once.
 */
import { saleOrderStage, type SaleOrderStage, type SaleOrderStageRow } from "@/lib/data/saleOrderStage";

export type FieldOrderStatusRow = SaleOrderStageRow & {
  id: string;
  order_number: string;
  customer_name: string | null;
};

export const FIELD_ORDER_STAGE: Record<SaleOrderStage, { label: string; chip: string; emoji: string }> = {
  pending: { label: "Pending", chip: "bg-amber-100 text-amber-700", emoji: "🕒" },
  confirmed: { label: "Accepted", chip: "bg-emerald-100 text-emerald-700", emoji: "✅" },
  on_hold: { label: "On hold", chip: "bg-slate-200 text-slate-700", emoji: "⏸️" },
  rejected: { label: "Rejected", chip: "bg-red-100 text-red-700", emoji: "❌" },
  partial: { label: "Part billed", chip: "bg-sky-100 text-sky-700", emoji: "🧾" },
  completed: { label: "Completed", chip: "bg-teal-100 text-teal-700", emoji: "🧾" },
  dispatching: { label: "Dispatched", chip: "bg-blue-100 text-blue-700", emoji: "📦" },
  delivered: { label: "Delivered", chip: "bg-emerald-600 text-white", emoji: "🚚" },
  invoiced: { label: "Invoiced", chip: "bg-green-600 text-white", emoji: "🧾" },
  cancelled: { label: "Cancelled", chip: "bg-red-500 text-white", emoji: "🚫" },
};

export function fieldOrderStage(row: SaleOrderStageRow): SaleOrderStage {
  return saleOrderStage(row);
}

export type FieldOrderStatusChange = {
  row: FieldOrderStatusRow;
  from: SaleOrderStage;
  to: SaleOrderStage;
};

export type StageSnapshot = Record<string, SaleOrderStage>;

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
    const from = previous?.[row.id];
    if (from && from !== to) changes.push({ row, from, to });
  }
  return { changes, next };
}

export function orderStatusAlertTitle(c: FieldOrderStatusChange): string {
  const s = FIELD_ORDER_STAGE[c.to];
  return `${s.emoji} Order ${c.row.order_number} ${s.label.toLowerCase()}`;
}

export function orderStatusAlertBody(c: FieldOrderStatusChange): string {
  const who = (c.row.customer_name || "").trim();
  const was = FIELD_ORDER_STAGE[c.from].label;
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
export function orderAlertNotificationId(orderId: string, stage: SaleOrderStage): number {
  let h = 7;
  for (const ch of `${orderId}:${stage}`) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return 1_500_000_000 + (Math.abs(h) % 500_000_000);
}
