import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CONVERTIBLE_SALE_ORDER_STATUSES,
  claimSaleOrderLines,
  linkBillToOrderLines,
  planSaleOrderConversion,
  type ConversionPlan,
  type OrderLineClaim,
} from "@/lib/data/saleOrderConversion";

/**
 * Sale Order dashboard → "Convert to Sale Bill" (Tausif, 29 Dec 2026): the click no longer saves
 * a bill by itself. It opens the Sale Bill page filled with the customer, salesman and the
 * order's pending items (qty up to stock, as the old convert window did). The shop adds or
 * removes items, adds extra charges, and saves by hand. Only on that save are the order's
 * quantities taken, from what the saved bill really holds, and the order becomes Partial or
 * Completed (confirmed), as the old convert did.
 */

/** Router state key the dashboard passes to /sales-invoice. */
export const SALE_BILL_FROM_SALE_ORDERS_STATE = "fromSaleOrders";

export type SaleBillFromSaleOrdersState = {
  /** Oldest first: it gets the qty first when two orders ask for the same item. */
  orderIds: string[];
  /** Qty to put on the bill per order line id (pending, capped to stock unless negative stock is allowed). */
  qtyByLine: Record<string, number>;
};

export type BillSourceOrder = {
  id: string;
  order_number: string;
  order_date?: string | null;
};

/** An order line as the Sale Bill needs it to match its lines on save. */
export type BillSourceOrderLine = {
  id: string;
  order_id: string;
  variant_id: string | null;
  product_id: string | null;
  barcode: string | null;
  size: string | null;
  color: string | null;
};

/** What the Sale Bill remembers while it was opened from sale orders. */
export type SaleBillOrderSource = {
  orders: BillSourceOrder[];
  lines: BillSourceOrderLine[];
};

/** A saved bill line, as matched to order lines. */
export type BillLineForOrder = {
  variantId?: string | null;
  productId?: string | null;
  barcode?: string | null;
  size?: string | null;
  color?: string | null;
  quantity: number;
};

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const round3 = (v: number) => Math.round(v * 1000) / 1000;

function lineKeys(l: { variantId?: string | null; barcode?: string | null; productId?: string | null; size?: string | null; color?: string | null }): string[] {
  const keys: string[] = [];
  if (l.variantId) keys.push(`v:${l.variantId}`);
  if (norm(l.barcode)) keys.push(`b:${norm(l.barcode)}`);
  if (l.productId) keys.push(`p:${l.productId}|${norm(l.size)}|${norm(l.color)}`);
  return keys;
}

/**
 * How much of the saved bill goes to each order line: bill qty per item (variant, else barcode,
 * else product + size + colour) is handed to the matching order lines in order (older order
 * first), each up to its pending qty now. Extra pieces the shop added stay on the bill only;
 * items it removed stay pending on the order.
 */
export function allocateBillToOrderLines(
  orderLines: ReadonlyArray<BillSourceOrderLine & { pending_qty: number | string | null }>,
  billLines: readonly BillLineForOrder[],
): Array<{ id: string; convert_qty: number }> {
  // Bill qty by the most exact key each bill line has.
  const billQty = new Map<string, number>();
  const billKeyOf = new Map<string, string>();
  for (const b of billLines) {
    const qty = Number(b.quantity) || 0;
    if (qty <= 0) continue;
    const keys = lineKeys(b);
    if (keys.length === 0) continue;
    const known = keys.find((k) => billKeyOf.has(k));
    const main = known ? billKeyOf.get(known)! : keys[0];
    billQty.set(main, (billQty.get(main) ?? 0) + qty);
    for (const k of keys) if (!billKeyOf.has(k)) billKeyOf.set(k, main);
  }
  const out: Array<{ id: string; convert_qty: number }> = [];
  for (const line of orderLines) {
    const pending = Math.max(0, Number(line.pending_qty) || 0);
    if (pending <= 0) continue;
    const key = lineKeys({ variantId: line.variant_id, barcode: line.barcode, productId: line.product_id, size: line.size, color: line.color })
      .map((k) => billKeyOf.get(k))
      .find(Boolean);
    if (!key) continue;
    const left = billQty.get(key) ?? 0;
    const take = round3(Math.min(pending, left));
    if (take <= 0) continue;
    billQty.set(key, round3(left - take));
    out.push({ id: line.id, convert_qty: take });
  }
  return out;
}

type FreshLine = BillSourceOrderLine & { order_qty: number | string | null; pending_qty: number | string | null; fulfilled_qty: number | string | null };

export type BillOrderPlan = {
  /** Orders that get qty from this bill, with the claims and their new status. */
  plans: Array<{ order: BillSourceOrder; claims: OrderLineClaim[]; newStatus: "confirmed" | "partial" }>;
};

/**
 * Read the orders again and work out what this bill takes from them. Returns a message when an
 * order was deleted or converted/closed on another screen meanwhile (the bill is not saved then).
 */
export async function planBillFromSaleOrders(
  client: SupabaseClient,
  organizationId: string,
  source: SaleBillOrderSource,
  billLines: readonly BillLineForOrder[],
): Promise<{ ok: true; plan: BillOrderPlan } | { ok: false; message: string }> {
  const ids = source.orders.map((o) => o.id);
  const [ordersRes, linesRes] = await Promise.all([
    client.from("sale_orders").select("id, status, deleted_at").eq("organization_id", organizationId).in("id", ids),
    client
      .from("sale_order_items")
      .select("id, order_id, variant_id, product_id, barcode, size, color, order_qty, pending_qty, fulfilled_qty")
      .in("order_id", ids)
      .is("deleted_at", null)
      .limit(5000),
  ]);
  if (ordersRes.error) throw ordersRes.error;
  if (linesRes.error) throw linesRes.error;
  const orderRows = new Map(((ordersRes.data ?? []) as Array<{ id: string; status: string | null; deleted_at: string | null }>).map((o) => [o.id, o]));
  const allLines = (linesRes.data ?? []) as FreshLine[];
  // Older order's lines first, each order's lines in the order they were read.
  const rank = new Map(ids.map((id, i) => [id, i]));
  const ordered = [...allLines].sort((a, b) => (rank.get(a.order_id) ?? 0) - (rank.get(b.order_id) ?? 0));
  const convert = allocateBillToOrderLines(ordered, billLines);

  const plans: BillOrderPlan["plans"] = [];
  for (const order of source.orders) {
    const lines = allLines.filter((l) => l.order_id === order.id);
    const mine = convert.filter((c) => lines.some((l) => l.id === c.id));
    const plan: ConversionPlan = planSaleOrderConversion(orderRows.get(order.id) ?? null, lines, mine);
    if (plan.ok === false) {
      const message = plan.message.replace("Open Convert again to see what is still pending. ", "");
      return { ok: false, message: source.orders.length > 1 ? `${order.order_number}: ${message}` : message };
    }
    if (plan.claims.length > 0) plans.push({ order, claims: plan.claims, newStatus: plan.newStatus });
  }
  return { ok: true, plan: { plans } };
}

/**
 * After the bill is saved: take the qty on the order lines, remember which lines the bill took
 * (SQL 224: delete gives it back), and set each order's status. Never throws: the bill is saved.
 * Returns problems to show the user (empty when all went well).
 */
export async function applyBillToSaleOrders(
  client: SupabaseClient,
  organizationId: string,
  saleId: string,
  plan: BillOrderPlan,
): Promise<string[]> {
  const problems: string[] = [];
  const claimed: OrderLineClaim[] = [];
  const statusOrders: BillOrderPlan["plans"] = [];
  for (const p of plan.plans) {
    try {
      await claimSaleOrderLines(client, p.claims);
      claimed.push(...p.claims);
      statusOrders.push(p);
    } catch {
      problems.push(`${p.order.order_number}: its pending qty changed on another screen, so it was not updated. Check the order.`);
    }
  }
  if (claimed.length > 0) {
    const linked = await linkBillToOrderLines(client, organizationId, saleId, claimed);
    if (linked === "failed") problems.push("If you delete this bill, check the order's pending qty by hand.");
  }
  for (const p of statusOrders) {
    const { data, error } = await client
      .from("sale_orders")
      .update({ status: p.newStatus } as never)
      .eq("id", p.order.id)
      .in("status", [...CONVERTIBLE_SALE_ORDER_STATUSES])
      .select("id");
    if (error || (data ?? []).length === 0) problems.push(`${p.order.order_number}: status could not be changed. Check it on the Sale Orders list.`);
  }
  return problems;
}
