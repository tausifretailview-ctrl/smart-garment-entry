import type { SupabaseClient } from "@supabase/supabase-js";
import { CONVERTIBLE_SALE_ORDER_STATUSES, mergeOrdersProblem } from "./saleOrderConversion";

/**
 * Merge (Dec 2026): a customer's 2-3 pending sale orders from different days made into ONE
 * sale order. The oldest order is kept; the other orders' lines move into it (with what was
 * already delivered on them), its amounts become the sum of all, and the others are marked
 * Cancelled with "Merged into SO/…" so they leave the pending list without losing their record.
 */

export type MergeOrderRow = {
  id: string;
  order_number: string | null;
  order_date: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  status: string | null;
  tax_type?: string | null;
  notes?: string | null;
  gross_amount?: number | string | null;
  discount_amount?: number | string | null;
  gst_amount?: number | string | null;
  flat_discount_amount?: number | string | null;
  flat_discount_percent?: number | string | null;
  round_off?: number | string | null;
  net_amount?: number | string | null;
};

export type SaleOrderMergePlan = {
  keep: MergeOrderRow;
  others: MergeOrderRow[];
  /** New amounts and status of the kept order. */
  keepUpdate: {
    gross_amount: number;
    discount_amount: number;
    gst_amount: number;
    flat_discount_amount: number;
    flat_discount_percent: number;
    round_off: number;
    net_amount: number;
    status: string;
    notes: string;
  };
};

const num = (v: unknown) => Number(v) || 0;
const r2 = (v: number) => Math.round(v * 100) / 100;

const byDate = (a: MergeOrderRow, b: MergeOrderRow) =>
  String(a.order_date ?? "").localeCompare(String(b.order_date ?? "")) ||
  String(a.order_number ?? "").localeCompare(String(b.order_number ?? ""), undefined, { numeric: true });

/** The note put on an order merged away. */
export const mergedIntoNote = (orderNumber: string) => `Merged into ${orderNumber}`;

export function planSaleOrderMerge(
  orders: readonly MergeOrderRow[],
): { ok: true; plan: SaleOrderMergePlan } | { ok: false; message: string } {
  const problem = mergeOrdersProblem(orders.map((o) => ({ ...o, order_number: o.order_number ?? "" })));
  if (problem) return { ok: false, message: problem };
  const sorted = [...orders].sort(byDate);
  const [keep, ...others] = sorted;
  const sum = (k: keyof MergeOrderRow) => r2(sorted.reduce((s, o) => s + num(o[k]), 0));
  const percents = new Set(sorted.map((o) => num(o.flat_discount_percent)));
  const otherNumbers = others.map((o) => o.order_number).filter(Boolean).join(", ");
  const mergedLine = `Merged from ${otherNumbers}`;
  return {
    ok: true,
    plan: {
      keep,
      others,
      keepUpdate: {
        gross_amount: sum("gross_amount"),
        discount_amount: sum("discount_amount"),
        gst_amount: sum("gst_amount"),
        flat_discount_amount: sum("flat_discount_amount"),
        flat_discount_percent: percents.size === 1 ? [...percents][0] : 0,
        round_off: sum("round_off"),
        net_amount: sum("net_amount"),
        // Something already delivered on any of them: the merged order is part done.
        status: sorted.some((o) => o.status === "partial") ? "partial" : "pending",
        notes: [String(keep.notes ?? "").trim(), mergedLine].filter(Boolean).join("\n"),
      },
    },
  };
}

const OPEN = [...CONVERTIBLE_SALE_ORDER_STATUSES] as string[];

/**
 * Merge in the database. The other orders are taken first (Cancelled, only while still open),
 * so a second screen converting them meanwhile stops this merge; on a later failure they are
 * put back as they were. Returns the kept order's number.
 */
export async function mergeSaleOrders(
  client: SupabaseClient,
  organizationId: string,
  orderIds: readonly string[],
): Promise<{ keptOrderNumber: string; mergedCount: number }> {
  const { data, error } = await client
    .from("sale_orders")
    .select(
      "id, order_number, order_date, customer_id, customer_name, status, tax_type, notes, gross_amount, discount_amount, gst_amount, flat_discount_amount, flat_discount_percent, round_off, net_amount, deleted_at",
    )
    .eq("organization_id", organizationId)
    .in("id", [...orderIds]);
  if (error) throw error;
  const rows = ((data ?? []) as Array<MergeOrderRow & { deleted_at?: string | null }>).filter((r) => !r.deleted_at);
  if (rows.length !== orderIds.length) throw new Error("One of the orders was deleted. Nothing was merged.");
  const res = planSaleOrderMerge(rows);
  if (res.ok === false) throw new Error(res.message);
  const { keep, others, keepUpdate } = res.plan;
  const keepNo = String(keep.order_number ?? "");

  const taken: MergeOrderRow[] = [];
  /** Undo for a failed merge; false when an order could not be put back. */
  const putBack = async (): Promise<boolean> => {
    let allBack = true;
    for (const o of taken) {
      const { error: backErr } = await client
        .from("sale_orders")
        .update({ status: o.status, notes: o.notes ?? null } as never)
        .eq("id", o.id)
        .eq("status", "cancelled");
      if (backErr) allBack = false;
    }
    return allBack;
  };
  const undoNote = (ok: boolean) => (ok ? " Nothing was merged." : " Check these orders on the list: one could not be put back.");

  try {
    for (const o of others) {
      const note = [String(o.notes ?? "").trim(), mergedIntoNote(keepNo)].filter(Boolean).join("\n");
      const { data: upd, error: e } = await client
        .from("sale_orders")
        .update({ status: "cancelled", notes: note } as never)
        .eq("id", o.id)
        .in("status", OPEN)
        .select("id");
      if (e) throw e;
      if ((upd ?? []).length === 0) throw new Error(`${o.order_number} changed on another screen. Nothing was merged.`);
      taken.push(o);
    }
    const { data: keepRows, error: keepErr } = await client
      .from("sale_orders")
      .update(keepUpdate as never)
      .eq("id", keep.id)
      .in("status", OPEN)
      .select("id");
    if (keepErr) throw keepErr;
    if ((keepRows ?? []).length === 0) throw new Error(`${keepNo} changed on another screen. Nothing was merged.`);
  } catch (e) {
    const ok = await putBack();
    if (ok) throw e;
    throw new Error(`${e instanceof Error ? e.message : String(e)}${undoNote(false)}`);
  }

  // Lines last: once they are in the kept order, the merge is done.
  const { error: moveErr } = await client
    .from("sale_order_items")
    .update({ order_id: keep.id } as never)
    .in("order_id", others.map((o) => o.id))
    .is("deleted_at", null);
  if (moveErr) {
    const othersBack = await putBack();
    const { error: keepBackErr } = await client
      .from("sale_orders")
      .update({
        gross_amount: num(keep.gross_amount),
        discount_amount: num(keep.discount_amount),
        gst_amount: num(keep.gst_amount),
        flat_discount_amount: num(keep.flat_discount_amount),
        flat_discount_percent: num(keep.flat_discount_percent),
        round_off: num(keep.round_off),
        net_amount: num(keep.net_amount),
        status: keep.status,
        notes: keep.notes ?? null,
      } as never)
      .eq("id", keep.id);
    throw new Error(`Could not move the items into ${keepNo}: ${moveErr.message}.${undoNote(othersBack && !keepBackErr)}`);
  }
  return { keptOrderNumber: keepNo, mergedCount: others.length + 1 };
}
