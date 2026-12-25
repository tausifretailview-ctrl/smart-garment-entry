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

/**
 * Lines changed at the same time (Dec 2026, ARK COLLECTION: a 996 pc order has ~300 lines and
 * one request after another took about a minute). Each line is still its own guarded update.
 */
export const SALE_ORDER_LINE_UPDATE_PARALLEL = 12;

async function eachInParallel<T>(items: readonly T[], work: (item: T) => Promise<void>, parallel = SALE_ORDER_LINE_UPDATE_PARALLEL) {
  let next = 0;
  const runners = Array.from({ length: Math.min(parallel, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await work(item);
    }
  });
  await Promise.all(runners);
}

/** Give back quantities taken by claimSaleOrderLines. Returns false when one could not be. */
export async function releaseSaleOrderLines(client: SupabaseClient, claims: readonly OrderLineClaim[]): Promise<boolean> {
  let allBack = true;
  await eachInParallel(claims, async (c) => {
    try {
      const back = await setLine(client, c.id, c.pending_qty, { pending_qty: c.fromPending, fulfilled_qty: c.fromFulfilled });
      if (!back) allBack = false;
    } catch {
      allBack = false;
    }
  });
  return allBack;
}

/**
 * Take the quantities on the order before the bill is saved. Throws (with everything given back)
 * when a line changed since it was read, i.e. another screen is converting the same order.
 * Lines are taken several at a time; after the first failure no new line is started, and every
 * line that was taken is given back.
 */
export async function claimSaleOrderLines(
  client: SupabaseClient,
  claims: readonly OrderLineClaim[],
): Promise<void> {
  const done: OrderLineClaim[] = [];
  let failure: unknown = null;
  await eachInParallel(claims, async (c) => {
    if (failure) return;
    try {
      const ok = await setLine(client, c.id, c.fromPending, { pending_qty: c.pending_qty, fulfilled_qty: c.fulfilled_qty });
      if (ok) done.push(c);
      else failure ??= new Error("This sale order changed on another screen. Open Convert again to see what is still pending. Nothing was billed.");
    } catch (e) {
      failure ??= e;
    }
  });
  if (failure) {
    await releaseSaleOrderLines(client, done);
    throw failure;
  }
}

/**
 * Merge (Dec 2026): a customer's 2-3 pending orders from different days billed as one Sale Bill.
 * Each order keeps its own lines and quantities; only the bill is shared.
 */
export type MergeableOrder = {
  id: string;
  order_number?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  status?: string | null;
  tax_type?: string | null;
};

/** Why these orders cannot go on one bill, or null when they can. */
export function mergeOrdersProblem(orders: readonly MergeableOrder[]): string | null {
  if (orders.length < 2) return "Tick two or more orders of the same customer.";
  const notOpen = orders.find((o) => !(CONVERTIBLE_SALE_ORDER_STATUSES as readonly string[]).includes(String(o.status ?? "")));
  if (notOpen) return `${notOpen.order_number || "An order"} is not pending. Only pending or partial orders can be merged.`;
  const customerKey = (o: MergeableOrder) => String(o.customer_id || o.customer_name || "").trim().toLowerCase();
  if (new Set(orders.map(customerKey)).size > 1) return "The ticked orders are for different customers. Merge only one customer's orders.";
  const taxKey = (o: MergeableOrder) => (o.tax_type === "exclusive" ? "exclusive" : "inclusive");
  if (new Set(orders.map(taxKey)).size > 1) return "Some ticked orders are GST inclusive and some exclusive. Convert them separately.";
  return null;
}

/** "SO/1" or "SO/1, SO/2" for the bill's note. */
export function convertedFromNote(orderNumbers: readonly string[]): string {
  const list = orderNumbers.filter(Boolean);
  return list.length > 1 ? `Converted from Sale Orders ${list.join(", ")}` : `Converted from Sale Order ${list[0] ?? ""}`;
}

/**
 * Default convert quantities when several orders ask for the same item: stock is shared, so
 * the older order's line gets it first and later lines get what is left.
 */
export function shareStockAcrossLines<T extends { stockKey: string; pending_qty: number; stock_qty: number }>(
  lines: readonly T[],
  /** Settings > Sale "Allow Sale Without Stock": every line takes its full pending qty. */
  allowNegativeStock = false,
): Array<T & { convert_qty: number; selected: boolean }> {
  const used = new Map<string, number>();
  return lines.map((l) => {
    if (allowNegativeStock) {
      const all = Math.max(0, l.pending_qty);
      return { ...l, convert_qty: all, selected: all > 0 };
    }
    const left = Math.max(0, l.stock_qty - (used.get(l.stockKey) ?? 0));
    const qty = Math.max(0, Math.min(l.pending_qty, left));
    used.set(l.stockKey, (used.get(l.stockKey) ?? 0) + qty);
    return { ...l, convert_qty: qty, selected: qty > 0 };
  });
}

/** Item (by stock key) whose ticked quantities add up to more than its stock, or null. */
export function overStockLine<T extends { stockKey: string; stock_qty: number; convert_qty: number; product_name?: string; size?: string }>(
  lines: readonly T[],
): T | null {
  const total = new Map<string, number>();
  for (const l of lines) total.set(l.stockKey, (total.get(l.stockKey) ?? 0) + (Number(l.convert_qty) || 0));
  return lines.find((l) => (total.get(l.stockKey) ?? 0) > l.stock_qty + 1e-9) ?? null;
}

/**
 * SQL 224 (Dec 2026): which order lines a converted bill took, so deleting or cancelling the bill
 * gives the qty back to the order and restoring it takes the qty again (trigger on sales).
 */
export function billLinksFromClaims(claims: readonly OrderLineClaim[]): Array<{ sale_order_item_id: string; qty: number }> {
  return claims
    .map((c) => ({ sale_order_item_id: c.id, qty: round3(c.fromPending - c.pending_qty) }))
    .filter((l) => l.qty > 0);
}

/** "saved" | "no-sql" (SQL 224 not run yet: nothing to do) | "failed" (the bill stays; delete won't give qty back). */
export async function linkBillToOrderLines(
  client: Pick<SupabaseClient, "rpc">,
  organizationId: string,
  saleId: string,
  claims: readonly OrderLineClaim[],
): Promise<"saved" | "no-sql" | "failed"> {
  const links = billLinksFromClaims(claims);
  if (links.length === 0) return "saved";
  try {
    const { error } = await client.rpc("link_sale_to_order_lines" as never, {
      p_org_id: organizationId,
      p_sale_id: saleId,
      p_links: links,
    } as never);
    if (!error) return "saved";
    const e = error as { code?: string; message?: string };
    if (e.code === "PGRST202" || e.code === "42883" || /link_sale_to_order_lines/.test(String(e.message ?? ""))) return "no-sql";
    return "failed";
  } catch {
    return "failed";
  }
}
