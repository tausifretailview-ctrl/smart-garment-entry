import type { SupabaseClient } from "@supabase/supabase-js";
import { articleNameOf, sameProductName } from "@/utils/salesmanArticle";

/**
 * Sale Bill → "Sale Order No.": a bill made by hand for a booked order (some items not
 * available, so the order was not converted). Saving the bill marks the order Invoiced, with
 * the bill's number, so the Sale Order dashboard and the Field Sales app show it.
 *
 * The bill's number / id / time live on the order (SQL 56 adds the columns). Until that SQL
 * runs, only the status is set.
 */

export const SALE_ORDER_INVOICED_STATUS = "invoiced";

/** Orders a bill can be linked to: still open for that customer. */
export const LINKABLE_SALE_ORDER_STATUSES = ["pending", "partial"];

export type LinkableSaleOrder = {
  id: string;
  order_number: string;
  order_date: string | null;
  net_amount: number | null;
  salesman: string | null;
  /** Login that booked it (field app orders keep the login email in `salesman`). */
  created_by?: string | null;
  status: string;
};

type DbError = { code?: string; message?: string } | null;

/** A column the database does not have yet (SQL 56 not run). */
export function isMissingColumnError(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /column .* does not exist|could not find the .* column/i.test(String(err.message || ""));
}

/** Customer's open orders, newest first, plus the order this bill is already linked to. */
export async function fetchLinkableSaleOrders(
  client: SupabaseClient,
  organizationId: string,
  customerId: string,
  alsoOrderId?: string | null,
): Promise<LinkableSaleOrder[]> {
  const cols = "id, order_number, order_date, net_amount, salesman, created_by, status";
  const { data, error } = await client
    .from("sale_orders")
    .select(cols)
    .eq("organization_id", organizationId)
    .eq("customer_id", customerId)
    .in("status", LINKABLE_SALE_ORDER_STATUSES)
    .is("deleted_at", null)
    .order("order_date", { ascending: false })
    .limit(50);
  if (error) throw error;
  const list = (data ?? []) as LinkableSaleOrder[];
  if (alsoOrderId && !list.some((o) => o.id === alsoOrderId)) {
    const { data: one } = await client.from("sale_orders").select(cols).eq("id", alsoOrderId).maybeSingle();
    if (one) list.unshift(one as LinkableSaleOrder);
  }
  return list;
}

/** The order an existing bill was linked to (null when none, or before SQL 56). */
export async function fetchOrderLinkedToSale(client: SupabaseClient, saleId: string): Promise<string | null> {
  const { data, error } = await client
    .from("sale_orders")
    .select("id")
    .eq("invoiced_sale_id", saleId)
    .is("deleted_at", null)
    .limit(1);
  if (error) return null;
  return (data?.[0] as { id?: string } | undefined)?.id ?? null;
}

/**
 * Review B9 (Dec 2026): the picked order, checked again just before the bill is saved. The
 * picker lists open orders when it loads; meanwhile the order may have been billed on another
 * screen (converted on the Sale Order dashboard, or linked to another bill). Billing it again
 * took its stock twice. True when the order is still open, or is already this bill's.
 * A failed read does not stop the save (the link step after it reports a problem).
 */
export async function isSaleOrderStillOpen(
  client: SupabaseClient,
  orderId: string,
  saleId?: string | null,
): Promise<boolean> {
  type Row = { status?: string | null; deleted_at?: string | null; invoiced_sale_id?: string | null };
  let res = await client.from("sale_orders").select("status, deleted_at, invoiced_sale_id").eq("id", orderId).maybeSingle();
  if (res.error && isMissingColumnError(res.error as DbError)) {
    res = await client.from("sale_orders").select("status, deleted_at").eq("id", orderId).maybeSingle();
  }
  if (res.error) return true;
  const row = res.data as Row | null;
  if (!row || row.deleted_at) return false;
  if (saleId && row.invoiced_sale_id === saleId) return true;
  return LINKABLE_SALE_ORDER_STATUSES.includes(String(row.status ?? ""));
}

/**
 * Mark the order Invoiced for this bill. Returns false when it could not be saved, or when the
 * order is no longer open (billed by another bill or converted meanwhile): its link is kept.
 */
export async function markSaleOrderInvoiced(
  client: SupabaseClient,
  orderId: string,
  sale: { id: string; saleNumber: string },
): Promise<boolean> {
  const full = {
    status: SALE_ORDER_INVOICED_STATUS,
    invoiced_sale_id: sale.id,
    invoiced_sale_number: sale.saleNumber,
    invoiced_at: new Date().toISOString(),
  };
  const { data, error } = await client
    .from("sale_orders")
    .update(full as never)
    .eq("id", orderId)
    .or(`status.in.(${LINKABLE_SALE_ORDER_STATUSES.join(",")}),invoiced_sale_id.eq.${sale.id}`)
    .select("id");
  if (!error) return (data ?? []).length > 0;
  if (!isMissingColumnError(error as DbError)) return false;
  const { data: rows, error: e2 } = await client
    .from("sale_orders")
    .update({ status: SALE_ORDER_INVOICED_STATUS } as never)
    .eq("id", orderId)
    .in("status", [...LINKABLE_SALE_ORDER_STATUSES, SALE_ORDER_INVOICED_STATUS])
    .select("id");
  return !e2 && (rows ?? []).length > 0;
}

/** The bill no longer covers this order (link changed on edit): back to Pending. */
export async function unmarkSaleOrderInvoiced(client: SupabaseClient, orderId: string): Promise<boolean> {
  const { error } = await client
    .from("sale_orders")
    .update({ status: "pending", invoiced_sale_id: null, invoiced_sale_number: null, invoiced_at: null } as never)
    .eq("id", orderId)
    .eq("status", SALE_ORDER_INVOICED_STATUS);
  if (!error) return true;
  if (!isMissingColumnError(error as DbError)) return false;
  const { error: statusOnlyError } = await client
    .from("sale_orders")
    .update({ status: "pending" } as never)
    .eq("id", orderId)
    .eq("status", SALE_ORDER_INVOICED_STATUS);
  return !statusOnlyError;
}

/** Bill numbers for invoiced orders on a page (empty before SQL 56). */
export async function fetchInvoicedSaleNumbers(
  client: SupabaseClient,
  orderIds: string[],
): Promise<Record<string, string>> {
  if (orderIds.length === 0) return {};
  const { data, error } = await client
    .from("sale_orders")
    .select("id, invoiced_sale_number")
    .in("id", orderIds.slice(0, 200));
  if (error) return {};
  const out: Record<string, string> = {};
  for (const r of (data ?? []) as Array<{ id: string; invoiced_sale_number?: string | null }>) {
    if (r.invoiced_sale_number) out[r.id] = r.invoiced_sale_number;
  }
  return out;
}

/** Short label for the order picker. */
export function linkableSaleOrderLabel(o: LinkableSaleOrder): string {
  const date = o.order_date ? String(o.order_date).slice(0, 10).split("-").reverse().join("/") : "";
  const amount = o.net_amount != null ? `₹${Math.round(Number(o.net_amount)).toLocaleString("en-IN")}` : "";
  return [o.order_number, date, amount, o.salesman || ""].filter(Boolean).join(" · ");
}

/** One line of the linked order, as the Sale Bill's ORDER QTY column needs it. */
export type SaleOrderLineQty = {
  variant_id: string | null;
  /** For the Size wise view's "ordered, not on the bill yet" line. */
  product_name?: string | null;
  product_id: string | null;
  barcode: string | null;
  size: string | null;
  color: string | null;
  order_qty: number | null;
  fulfilled_qty: number | null;
  pending_qty: number | null;
};

/** The linked order's lines (quantities only). Empty on any error: the column then shows "—". */
export async function fetchSaleOrderLineQtys(client: SupabaseClient, orderId: string): Promise<SaleOrderLineQty[]> {
  if (!orderId) return [];
  const { data, error } = await client
    .from("sale_order_items")
    .select("variant_id, product_id, product_name, barcode, size, color, order_qty, fulfilled_qty, pending_qty")
    .eq("order_id", orderId)
    .is("deleted_at", null)
    .limit(1000);
  if (error) return [];
  return (data ?? []) as SaleOrderLineQty[];
}

/**
 * What a bill line is matched on: the item id, else the barcode, else product + size + colour,
 * else article name + size + colour.
 */
export type SaleOrderMatchLine = {
  variantId?: string | null;
  barcode?: string | null;
  productId?: string | null;
  /** Bill side: the line's shown name ("7510-GENTS-RED CHIEF-..." = name-style-brand-category). */
  productName?: string | null;
  size?: string | null;
  color?: string | null;
};

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** Article of a product name: without its size / colour words and bracketed MRP, case and spaces ignored. */
function articleOf(name: string, size: string | null | undefined, color: string | null | undefined): string {
  return sameProductName(articleNameOf(name, [size], [color]));
}

const nameKey = (article: string, line: SaleOrderMatchLine) => `n:${article}|${norm(line.size)}|${norm(line.color)}`;

/**
 * An article name without its size-group word ("BINGO VELCRO 2X5" → "BINGO VELCRO").
 * DEEJAY & SONS keeps one article as a master per size group (BINGO VELCRO, BINGO VELCRO 2X5,
 * BINGO VELCRO 11X1): the order may be booked on one master and the shop scans another's barcode
 * (SO/26-27/1, Dec 2026: WHITE size 4 showed "no order").
 */
export function articleWithoutSizeGroup(article: string): string {
  return sameProductName(String(article ?? "").replace(/(^|[\s_-])\d{1,2}\s*[x×]\s*\d{1,2}(?=$|[\s_-])/gi, " ").replace(/[\s_-]+$/, ""));
}

/** Last-resort key: article without size group + size + colour. Never joins two order lines. */
const groupFreeKey = (article: string, line: SaleOrderMatchLine) => `g:${articleWithoutSizeGroup(article)}|${norm(line.size)}|${norm(line.color)}`;

/**
 * Every key a line can be matched by, most exact first.
 *
 * The name key is for one article kept as several products (a price lot or an MRP lot is its
 * own product): Field Sales orders one lot ("7510 (1022.95)" size 10) and the shop scans
 * another lot's barcode ("7510" MRP 1945). Ids differ, the article, size and colour do not
 * (SO/26-27/15, Dec 2026: such sizes showed "no order").
 */
function matchKeys(line: SaleOrderMatchLine, side: "order" | "bill"): string[] {
  const keys: string[] = [];
  if (line.variantId) keys.push(`v:${line.variantId}`);
  if (norm(line.barcode)) keys.push(`b:${norm(line.barcode)}`);
  if (line.productId) keys.push(`p:${line.productId}|${norm(line.size)}|${norm(line.color)}`);
  const name = String(line.productName ?? "").trim();
  if (name && norm(line.size)) {
    const articles: string[] = [];
    if (side === "order") {
      articles.push(articleOf(name, line.size, line.color));
    } else {
      // The bill shows name-style-brand-category: try the whole text, then each shorter "-" prefix.
      const parts = name.split("-");
      for (let n = parts.length; n >= 1; n--) {
        const article = articleOf(parts.slice(0, n).join("-"), line.size, line.color);
        if (article) articles.push(article);
      }
    }
    for (const a of articles) keys.push(nameKey(a, line));
    // Then the same names without a size-group word (another size group's master of the article).
    for (const a of articles) if (articleWithoutSizeGroup(a)) keys.push(groupFreeKey(a, line));
  }
  return [...new Set(keys)];
}

export type SaleOrderQtyNeed = {
  /** The key both the order line and the bill lines resolve to (for adding up billed qty). */
  key: string;
  /** Still to deliver: the pending quantity once part was delivered, else the ordered quantity. */
  required: number;
  ordered: number;
  delivered: number;
};

/**
 * Lookup from bill line to the linked order's quantity for that item. Order lines with the
 * same item are added up. Returns null for a bill line the order does not have.
 */
export function buildSaleOrderQtyLookup(
  rows: readonly SaleOrderLineQty[],
): (line: SaleOrderMatchLine) => SaleOrderQtyNeed | null {
  const needs = new Map<string, SaleOrderQtyNeed>();
  const alias = new Map<string, string>();
  for (const r of rows) {
    const keys = matchKeys(
      { variantId: r.variant_id, barcode: r.barcode, productId: r.product_id, productName: r.product_name, size: r.size, color: r.color },
      "order",
    );
    if (keys.length === 0) continue;
    // One order item is stored under its most exact key; its other keys point to it.
    // The size-group-free key only finds a line, it never adds two order lines together.
    const joinBy = keys.find((k) => !k.startsWith("g:") && alias.has(k));
    const main = joinBy ? alias.get(joinBy)! : keys[0];
    const ordered = Number(r.order_qty) || 0;
    const delivered = Number(r.fulfilled_qty) || 0;
    const pending = Math.max(0, Number(r.pending_qty ?? ordered - delivered) || 0);
    const required = delivered > 0 ? pending : ordered;
    const prev = needs.get(main);
    needs.set(main, {
      key: main,
      required: (prev?.required ?? 0) + required,
      ordered: (prev?.ordered ?? 0) + ordered,
      delivered: (prev?.delivered ?? 0) + delivered,
    });
    for (const k of keys) if (!alias.has(k)) alias.set(k, main);
  }
  return (line) => {
    for (const k of matchKeys(line, "bill")) {
      const main = alias.get(k);
      if (main) return needs.get(main) ?? null;
    }
    return null;
  };
}

/** Short note under the ORDER QTY number: how the bill's total for that item compares. */
export function saleOrderQtyHint(required: number, billed: number): { text: string; tone: "short" | "extra" | "match" } {
  const diff = Math.round((billed - required) * 1000) / 1000;
  if (diff < 0) return { text: `${-diff} short`, tone: "short" };
  if (diff > 0) return { text: `${diff} extra`, tone: "extra" };
  return { text: "matches", tone: "match" };
}
