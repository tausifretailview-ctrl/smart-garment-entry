import { supabase } from "@/integrations/supabase/client";

export type DocumentEditEvent = {
  id: string;
  timestamp: string;
  userEmail?: string | null;
  lines: string[];
};

const EDIT_ACTION_RE = /UPDATE|EDIT|MODIFY/i;
const NON_EDIT_ACTION_RE = /CREATE|DELETE|CANCEL|RESTORE|SOFT_DELETE/i;
/** Settlement writes right after a save (POS payment columns), not a user's edit. */
const AUTO_ACTION_RE = /_AUTO_UPDATED$/i;

/** Header and line rows of one save land within a moment of each other: show them as one edit. */
const SAME_SAVE_WINDOW_MS = 10_000;

function isEditAction(action: string): boolean {
  if (!action) return false;
  if (AUTO_ACTION_RE.test(action)) return false;
  if (NON_EDIT_ACTION_RE.test(action) && !EDIT_ACTION_RE.test(action)) return false;
  return EDIT_ACTION_RE.test(action);
}

function fmtMoneyValue(value: unknown): string | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return `₹${n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Audited sale/purchase fields shown in History, in display order. */
const DELTA_FIELDS: ReadonlyArray<{ key: string; label: string; money: boolean }> = [
  { key: "customer_name", label: "customer", money: false },
  { key: "customer_phone", label: "customer mobile", money: false },
  { key: "sale_date", label: "bill date", money: false },
  { key: "salesman", label: "salesman", money: false },
  { key: "net_amount", label: "net amount", money: true },
  { key: "gross_amount", label: "gross amount", money: true },
  { key: "flat_discount_amount", label: "invoice discount", money: true },
  { key: "flat_discount_percent", label: "invoice discount %", money: false },
  { key: "discount_amount", label: "item discount", money: true },
  { key: "sale_return_adjust", label: "S/R adjust", money: true },
  { key: "advance_adjust", label: "advance adjust", money: true },
  { key: "points_redeemed_amount", label: "points redeemed", money: true },
  { key: "paid_amount", label: "paid amount", money: true },
  { key: "payment_status", label: "payment status", money: false },
  { key: "payment_method", label: "payment method", money: false },
  { key: "cash_amount", label: "cash", money: true },
  { key: "upi_amount", label: "UPI", money: true },
  { key: "card_amount", label: "card", money: true },
];

/** Item lines written by the database for SALE_ITEMS_EDITED ("Added: …", "Removed: …", qty / price). */
export function itemChangeLines(newValues: Record<string, unknown> | null | undefined): string[] {
  const raw = newValues?.item_changes;
  if (!Array.isArray(raw)) return [];
  return raw.filter((l): l is string => typeof l === "string" && l.trim() !== "");
}

function fmtDeltaValue(key: string, v: unknown): string {
  if (v == null || v === "") return "—";
  if (key === "sale_date") {
    const t = Date.parse(String(v));
    if (Number.isFinite(t)) {
      return new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    }
  }
  return String(v);
}

export function summarizeValueDelta(
  oldValues: Record<string, unknown> | null | undefined,
  newValues: Record<string, unknown> | null | undefined,
): string[] {
  const lines: string[] = [];
  for (const { key, label, money } of DELTA_FIELDS) {
    const oldV = oldValues?.[key];
    const newV = newValues?.[key];
    if (oldV === undefined && newV === undefined) continue;
    if (money) {
      // 100 vs 100.00 from numeric columns is not a change.
      if (Number(oldV ?? 0) === Number(newV ?? 0)) continue;
      const from = fmtMoneyValue(oldV ?? 0);
      const to = fmtMoneyValue(newV ?? 0);
      if (from && to) lines.push(`${label}: ${from} → ${to}`);
      else if (to) lines.push(`${label}: ${to}`);
    } else {
      if (String(oldV ?? "") === String(newV ?? "")) continue;
      const from = fmtDeltaValue(key, oldV);
      const to = fmtDeltaValue(key, newV);
      if (from === to) continue;
      lines.push(`${label}: ${from} → ${to}`);
    }
  }
  return lines.slice(0, 12);
}

/**
 * One save writes a header row (amounts, customer) and a line row (items) a moment apart:
 * join rows by the same user within a few seconds into one edit. Lines not yet prefixed.
 */
export function mergeSameSaveEdits(events: DocumentEditEvent[]): DocumentEditEvent[] {
  const out: DocumentEditEvent[] = [];
  for (const ev of events) {
    const prev = out[out.length - 1];
    const gap = prev ? Math.abs(new Date(ev.timestamp).getTime() - new Date(prev.timestamp).getTime()) : Infinity;
    if (prev && (prev.userEmail || "") === (ev.userEmail || "") && gap <= SAME_SAVE_WINDOW_MS) {
      for (const l of ev.lines) if (!prev.lines.includes(l)) prev.lines.push(l);
      continue;
    }
    out.push({ ...ev, lines: [...ev.lines] });
  }
  return out;
}

/**
 * Load edit/update audit rows for a sale or purchase bill.
 * Falls back to a single updated_at event when audit rows are missing
 * but the document was clearly changed after create.
 */
export async function fetchDocumentEditEvents(opts: {
  organizationId: string;
  entityId: string;
  entityTypes: string[];
  createdAt: string;
  updatedAt?: string | null;
  /** Timestamps that often bump updated_at (payments, cancel) — suppress fallback if matched. */
  ignoreUpdatedNearTimestamps?: string[];
}): Promise<DocumentEditEvent[]> {
  const {
    organizationId,
    entityId,
    entityTypes,
    createdAt,
    updatedAt,
    ignoreUpdatedNearTimestamps = [],
  } = opts;

  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, action, created_at, user_email, old_values, new_values")
    .eq("organization_id", organizationId)
    .eq("entity_id", entityId)
    .in("entity_type", entityTypes)
    .order("created_at", { ascending: true })
    .limit(100);

  if (error) {
    console.warn("[documentHistoryEdits] audit_logs query failed", error.message);
  }

  const fromAudit = mergeSameSaveEdits(
    (data || [])
      .filter((row) => isEditAction(row.action || ""))
      .map((row) => {
        const newValues = (row.new_values as Record<string, unknown> | null) || null;
        return {
          id: `audit-edit-${row.id}`,
          timestamp: row.created_at || createdAt,
          userEmail: row.user_email,
          lines: [
            ...summarizeValueDelta((row.old_values as Record<string, unknown> | null) || null, newValues),
            ...itemChangeLines(newValues),
          ],
        };
      }),
  ).map((ev) => ({
    ...ev,
    lines: [
      ...(ev.userEmail ? [`By: ${ev.userEmail}`] : []),
      ...(ev.lines.length > 0 ? ev.lines : ["Document details were updated"]),
    ],
  }));

  if (fromAudit.length > 0) return fromAudit;

  if (!updatedAt) return [];
  const createdMs = new Date(createdAt).getTime();
  const updatedMs = new Date(updatedAt).getTime();
  if (!Number.isFinite(createdMs) || !Number.isFinite(updatedMs)) return [];
  // Require a clear gap so create→trigger noise does not look like an edit.
  if (updatedMs - createdMs < 90_000) return [];

  for (const ts of ignoreUpdatedNearTimestamps) {
    if (!ts) continue;
    const t = new Date(ts).getTime();
    if (Number.isFinite(t) && Math.abs(updatedMs - t) < 15_000) return [];
  }

  return [
    {
      id: `fallback-edit-${entityId}`,
      timestamp: updatedAt,
      lines: ["Document details were updated"],
    },
  ];
}
