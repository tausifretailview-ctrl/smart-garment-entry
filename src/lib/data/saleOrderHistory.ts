/**
 * Sale Order history (Dec 2026): the timeline in the History window opened from the Order No
 * on the Sale Order Dashboard. Edits, Accept / Hold / Reject, dispatch and status changes come
 * from audit_logs rows (entity_type 'sale_order', SQL 20271225120000); bills made from the order
 * come from sales; dispatch / delivered times on the order fill in for orders changed before
 * that SQL was run.
 */

export type SaleOrderHistoryOrder = {
  id: string;
  order_number?: string | null;
  created_at: string;
  net_amount?: number | null;
  salesman?: string | null;
  order_source?: string | null;
  expected_delivery_date?: string | null;
  dispatch_started_at?: string | null;
  delivered_at?: string | null;
  dispatch_staff?: string | null;
  deleted_at?: string | null;
};

export type SaleOrderAuditRow = {
  id: string;
  action: string | null;
  created_at: string | null;
  user_email?: string | null;
  old_values?: Record<string, unknown> | null;
  new_values?: Record<string, unknown> | null;
};

export type SaleOrderBillRow = {
  id: string;
  sale_number?: string | null;
  net_amount?: number | null;
  created_at?: string | null;
  sale_date?: string | null;
  qty?: number | null;
  is_cancelled?: boolean | null;
};

export type SaleOrderTimelineType =
  | "created"
  | "edited"
  | "acceptance"
  | "dispatch"
  | "status"
  | "bill"
  | "deleted";

export type SaleOrderTimelineEntry = {
  id: string;
  type: SaleOrderTimelineType;
  timestamp: string;
  icon: string;
  title: string;
  lines: string[];
  /** Who saved it (also the first "By:" line); used to join one save's rows. */
  userEmail?: string | null;
};

const SAME_SAVE_WINDOW_MS = 10_000;
const NEAR_MS = 15_000;

export const fmtRupees = (n: unknown) =>
  `₹${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function saleOrderStatusWord(v: unknown): string {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return "—";
  if (s === "pending") return "Pending";
  if (s === "partial" || s === "partially_fulfilled") return "Partly billed";
  if (s === "completed" || s === "fulfilled") return "Completed";
  if (s === "invoiced") return "Invoiced";
  if (s === "cancelled") return "Cancelled";
  return titleCase(s);
}

export function acceptanceWord(v: unknown): string {
  const s = String(v ?? "").toLowerCase();
  if (s === "accepted") return "Accepted";
  if (s === "hold") return "On hold";
  if (s === "rejected") return "Rejected";
  return s ? titleCase(s) : "—";
}

const fmtDate = (v: unknown): string => {
  if (v == null || v === "") return "—";
  const t = Date.parse(String(v));
  if (!Number.isFinite(t)) return String(v);
  return new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

/** Order fields shown in an edit, in display order. */
const ORDER_DELTA_FIELDS: ReadonlyArray<{ key: string; label: string; kind: "money" | "date" | "text" }> = [
  { key: "customer_name", label: "customer", kind: "text" },
  { key: "customer_phone", label: "customer mobile", kind: "text" },
  { key: "order_date", label: "order date", kind: "date" },
  { key: "expected_delivery_date", label: "delivery date", kind: "date" },
  { key: "salesman", label: "salesman", kind: "text" },
  { key: "net_amount", label: "amount", kind: "money" },
  { key: "gross_amount", label: "gross amount", kind: "money" },
  { key: "discount_amount", label: "item discount", kind: "money" },
  { key: "flat_discount_amount", label: "order discount", kind: "money" },
  { key: "flat_discount_percent", label: "order discount %", kind: "text" },
  { key: "notes", label: "notes", kind: "text" },
];

export function orderValueDelta(
  oldV: Record<string, unknown> | null | undefined,
  newV: Record<string, unknown> | null | undefined,
): string[] {
  const lines: string[] = [];
  for (const { key, label, kind } of ORDER_DELTA_FIELDS) {
    const a = oldV?.[key];
    const b = newV?.[key];
    if (a === undefined && b === undefined) continue;
    if (kind === "money") {
      if (Number(a ?? 0) === Number(b ?? 0)) continue;
      lines.push(`${label}: ${fmtRupees(a)} → ${fmtRupees(b)}`);
    } else if (kind === "date") {
      const from = fmtDate(a);
      const to = fmtDate(b);
      if (from !== to) lines.push(`${label}: ${from} → ${to}`);
    } else {
      if (String(a ?? "").trim() === String(b ?? "").trim()) continue;
      const from = String(a ?? "").trim() || "—";
      const to = String(b ?? "").trim() || "—";
      lines.push(`${label}: ${from} → ${to}`);
    }
  }
  return lines;
}

function itemChanges(newV: Record<string, unknown> | null | undefined): string[] {
  const raw = newV?.item_changes;
  return Array.isArray(raw) ? raw.filter((l): l is string => typeof l === "string" && l.trim() !== "") : [];
}

const by = (email?: string | null) => (email ? [`By: ${email}`] : []);

/** A bill's notes name this order ("Converted from Sale Order SO/26-27/3"), not SO/26-27/30. */
export function notesNameOrder(notes: string | null | undefined, orderNumber: string): boolean {
  const num = orderNumber.trim();
  if (!notes || !num) return false;
  // A plain number ("1", Settings → Sale Order number {N}) is found everywhere in a note ("1 box"):
  // it counts only in the "Converted from Sale Order(s) 1, 2" list.
  if (/^\d+$/.test(num)) {
    return [...notes.matchAll(/Converted from Sale Orders?\s+([^\n]*)/gi)].some((m) =>
      m[1].split(",").some((part) => part.trim().split(/\s/)[0] === num),
    );
  }
  const esc = num.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9/])${esc}(?![0-9A-Za-z])`, "i").test(notes);
}

export function buildSaleOrderTimeline(input: {
  order: SaleOrderHistoryOrder;
  audit: SaleOrderAuditRow[];
  bills: SaleOrderBillRow[];
}): SaleOrderTimelineEntry[] {
  const { order, audit, bills } = input;
  const out: SaleOrderTimelineEntry[] = [];
  const rows = [...audit].sort(
    (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
  );

  const createdRow = rows.find((r) => r.action === "SALE_ORDER_CREATED");
  out.push({
    id: `created-${order.id}`,
    type: "created",
    timestamp: order.created_at,
    icon: "📋",
    title: "Order Created",
    lines: [
      ...by(createdRow?.user_email),
      `Amount: ${fmtRupees(createdRow?.new_values?.net_amount ?? order.net_amount)}`,
      ...(order.salesman ? [`Salesman: ${order.salesman}`] : []),
      ...(order.order_source ? [`From: ${titleCase(String(order.order_source))}`] : []),
    ],
  });

  for (const r of rows) {
    const ts = r.created_at || order.created_at;
    const action = r.action || "";
    if (action === "SALE_ORDER_UPDATED" || action === "SALE_ORDER_ITEMS_EDITED") {
      const lines = [...orderValueDelta(r.old_values, r.new_values), ...itemChanges(r.new_values)];
      if (lines.length === 0) continue;
      // Saving an order writes the header and its lines a moment apart: one edit.
      const prev = out[out.length - 1];
      if (
        prev?.type === "edited" &&
        (prev.userEmail || "") === (r.user_email || "") &&
        Math.abs(new Date(ts).getTime() - new Date(prev.timestamp).getTime()) <= SAME_SAVE_WINDOW_MS
      ) {
        for (const l of lines) if (!prev.lines.includes(l)) prev.lines.push(l);
        continue;
      }
      // Right after a new order is saved: part of creating it, not an edit.
      if (
        !createdRow ||
        new Date(ts).getTime() - new Date(order.created_at).getTime() > 60_000 ||
        (r.user_email || "") !== (createdRow.user_email || "")
      ) {
        out.push({ id: `audit-${r.id}`, type: "edited", timestamp: ts, icon: "✏️", title: "Order Edited", userEmail: r.user_email, lines: [...by(r.user_email), ...lines] });
      }
    } else if (action === "SALE_ORDER_ACCEPTANCE") {
      const v = String(r.new_values?.acceptance_status ?? "").toLowerCase();
      const title = v === "accepted" ? "Order Accepted" : v === "hold" ? "Order Put on Hold" : v === "rejected" ? "Order Rejected" : "Acceptance Changed";
      out.push({
        id: `audit-${r.id}`,
        type: "acceptance",
        timestamp: ts,
        icon: v === "accepted" ? "✅" : v === "hold" ? "⏸️" : v === "rejected" ? "⛔" : "🔁",
        title,
        lines: [
          ...by(r.user_email),
          ...(r.old_values?.acceptance_status ? [`Was: ${acceptanceWord(r.old_values.acceptance_status)}`] : []),
        ],
      });
    } else if (action === "SALE_ORDER_DISPATCH") {
      out.push({
        id: `audit-${r.id}`,
        type: "dispatch",
        timestamp: ts,
        icon: "📦",
        title: `Dispatch: ${titleCase(String(r.new_values?.dispatch_status ?? "updated"))}`,
        lines: [...by(r.user_email), `${titleCase(String(r.old_values?.dispatch_status ?? "—"))} → ${titleCase(String(r.new_values?.dispatch_status ?? "—"))}`],
      });
    } else if (action === "SALE_ORDER_STATUS") {
      const to = String(r.new_values?.status ?? "");
      out.push({
        id: `audit-${r.id}`,
        type: "status",
        timestamp: ts,
        icon: to.toLowerCase() === "cancelled" ? "❌" : "🔖",
        title: `Status: ${saleOrderStatusWord(to)}`,
        lines: [...by(r.user_email), `${saleOrderStatusWord(r.old_values?.status)} → ${saleOrderStatusWord(to)}`],
      });
    } else if (action === "SALE_ORDER_DELETED" || action === "SALE_ORDER_RESTORED") {
      out.push({
        id: `audit-${r.id}`,
        type: "deleted",
        timestamp: ts,
        icon: action === "SALE_ORDER_DELETED" ? "🗑️" : "♻️",
        title: action === "SALE_ORDER_DELETED" ? "Moved to Recycle Bin" : "Restored",
        lines: by(r.user_email),
      });
    }
  }

  const hasNear = (ts: string, type: SaleOrderTimelineType) =>
    out.some((e) => e.type === type && Math.abs(new Date(e.timestamp).getTime() - new Date(ts).getTime()) <= NEAR_MS);

  if (order.dispatch_started_at && !hasNear(order.dispatch_started_at, "dispatch")) {
    out.push({
      id: `dispatch-start-${order.id}`,
      type: "dispatch",
      timestamp: order.dispatch_started_at,
      icon: "📦",
      title: "Dispatch Started",
      lines: order.dispatch_staff ? [`Staff: ${order.dispatch_staff}`] : [],
    });
  }
  if (order.delivered_at && !hasNear(order.delivered_at, "dispatch")) {
    out.push({ id: `delivered-${order.id}`, type: "dispatch", timestamp: order.delivered_at, icon: "🚚", title: "Delivered", lines: [] });
  }

  for (const b of bills) {
    out.push({
      id: `bill-${b.id}`,
      type: "bill",
      timestamp: b.created_at || b.sale_date || order.created_at,
      icon: "🧾",
      title: `Sale Bill ${b.sale_number || ""}`.trim(),
      lines: [
        `Amount: ${fmtRupees(b.net_amount)}${b.qty ? ` · Qty ${b.qty}` : ""}`,
        ...(b.is_cancelled ? ["Bill cancelled"] : []),
      ],
    });
  }

  return out.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
}
