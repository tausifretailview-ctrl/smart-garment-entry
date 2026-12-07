import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Review B9 (Dec 2026): Sale Order dashboard → "Convert to Sale Bill".
 *
 * The bill was saved first and the order's quantities after it, one request per line, from a
 * snapshot taken when the dialog opened. A failure after the bill (or a second screen converting
 * the same order) left the order pending, so it was billed again and the stock went out twice.
 *
 * Now the order is read again and its quantities are taken first: each line is changed only if
 * its pending quantity is still what was read (a second screen then finds it changed and stops).
 * Only then is the bill saved; if the bill fails, the quantities are given back.
 */

export const CONVERTIBLE_SALE_ORDER_STATUSES = ["pending", "partial"] as const;

export type FreshOrderLine = {
  id: string;
  order_qty: number | string | null;
  pending_qty: number | string | null;
  fulfilled_qty?: number | string | null;
};

export type OrderLineClaim = {
  id: string;
  /** Pending quantity read just now; the line is changed only while it still is this. */
  fromPending: number;
  /** Delivered quantity read just now (put back as it was when the bill fails). */
  fromFulfilled: number;
  pending_qty: number;
  fulfilled_qty: number;
};

export type ConversionPlan =
  | { ok: true; claims: OrderLineClaim[]; newStatus: "confirmed" | "partial" }
  | { ok: false; message: string };

const num = (v: unknown) => Number(v) || 0;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** What the conversion changes on the order, checked against the order as it is now. */
export function planSaleOrderConversion(
  order: { status: string | null; deleted_at?: string | null } | null,
  lines: readonly FreshOrderLine[],
  convert: ReadonlyArray<{ id: string; convert_qty: number }>,
): ConversionPlan {
  if (!order || order.deleted_at) return { ok: false, message: "This sale order was deleted. Nothing was billed." };
  if (!(CONVERTIBLE_SALE_ORDER_STATUSES as readonly string[]).includes(String(order.status ?? ""))) {
    return { ok: false, message: "This sale order was already converted or closed on another screen. Nothing was billed." };
  }
  const byId = new Map(lines.map((l) => [l.id, l]));
  const claims: OrderLineClaim[] = [];
  for (const c of convert) {
    const line = byId.get(c.id);
    const pending = line ? num(line.pending_qty) : 0;
    if (!line || c.convert_qty > pending + 1e-9) {
      return { ok: false, message: "This sale order changed on another screen. Open Convert again to see what is still pending. Nothing was billed." };
    }
    const left = round3(pending - c.convert_qty);
    claims.push({
      id: c.id,
      fromPending: pending,
      fromFulfilled: num(line.fulfilled_qty),
      pending_qty: left,
      fulfilled_qty: round3(num(line.order_qty) - left),
    });
  }
  const claimed = new Map(claims.map((c) => [c.id, c.pending_qty]));
  const allDone = lines.every((l) => (claimed.has(l.id) ? claimed.get(l.id)! : num(l.pending_qty)) <= 0);
  return { ok: true, claims, newStatus: allDone ? "confirmed" : "partial" };
}

/** The order and its lines as they are in the database now. */
export async function fetchOrderForConversion(
  client: SupabaseClient,
  organizationId: string,
  orderId: string,
): Promise<{ order: { status: string | null; deleted_at: string | null } | null; lines: FreshOrderLine[] }> {
  const [orderRes, linesRes] = await Promise.all([
    client.from("sale_orders").select("status, deleted_at").eq("id", orderId).eq("organization_id", organizationId).maybeSingle(),
    client.from("sale_order_items").select("id, order_qty, pending_qty, fulfilled_qty").eq("order_id", orderId).is("deleted_at", null).limit(1000),
  ]);
  if (orderRes.error) throw orderRes.error;
  if (linesRes.error) throw linesRes.error;
  return {
    order: (orderRes.data as { status: string | null; deleted_at: string | null } | null) ?? null,
    lines: (linesRes.data ?? []) as FreshOrderLine[],
  };
}

async function setLine(client: SupabaseClient, id: string, whilePending: number, values: { pending_qty: number; fulfilled_qty: number }) {
  const { data, error } = await client
    .from("sale_order_items")
    .update(values as never)
    .eq("id", id)
    .eq("pending_qty", whilePending as never)
    .select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Give back quantities taken by claimSaleOrderLines. Returns false when one could not be. */
export async function releaseSaleOrderLines(client: SupabaseClient, claims: readonly OrderLineClaim[]): Promise<boolean> {
  let allBack = true;
  for (const c of claims) {
    try {
      const back = await setLine(client, c.id, c.pending_qty, { pending_qty: c.fromPending, fulfilled_qty: c.fromFulfilled });
      if (!back) allBack = false;
    } catch {
      allBack = false;
    }
  }
  return allBack;
}

/**
 * Take the quantities on the order before the bill is saved. Throws (with everything given back)
 * when a line changed since it was read, i.e. another screen is converting the same order.
 */
export async function claimSaleOrderLines(
  client: SupabaseClient,
  claims: readonly OrderLineClaim[],
): Promise<void> {
  const done: OrderLineClaim[] = [];
  for (const c of claims) {
    let ok = false;
    try {
      ok = await setLine(client, c.id, c.fromPending, { pending_qty: c.pending_qty, fulfilled_qty: c.fulfilled_qty });
    } catch (e) {
      await releaseSaleOrderLines(client, done);
      throw e;
    }
    if (!ok) {
      await releaseSaleOrderLines(client, done);
      throw new Error("This sale order changed on another screen. Open Convert again to see what is still pending. Nothing was billed.");
    }
    done.push(c);
  }
}
