/**
 * Sale Order print / PDF of only part of an order (Dec 2026, Tausif, ARK COLLECTION).
 *
 * A partly billed order (e.g. 945 of 948) needs a PDF of the items still pending ("short", not
 * billed for want of stock) or of the items already converted to the Sale Bill. Each line's qty
 * becomes its pending / billed qty, lines with 0 are dropped, and the money totals are scaled by
 * the share of the order's value that is left, so the PDF adds up to its own lines.
 */

export type SaleOrderPrintPart = "full" | "pending" | "billed";

export type SaleOrderPrintLine = {
  order_qty?: number | string | null;
  fulfilled_qty?: number | string | null;
  pending_qty?: number | string | null;
  line_total?: number | string | null;
  deleted_at?: string | null;
  [key: string]: unknown;
};

const num = (v: unknown) => Number(v) || 0;
const round2 = (v: number) => Math.round(v * 100) / 100;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function lineBilledQty(line: SaleOrderPrintLine): number {
  const ordered = num(line.order_qty);
  if (line.fulfilled_qty != null && line.fulfilled_qty !== "") return num(line.fulfilled_qty);
  return Math.max(0, ordered - num(line.pending_qty));
}

export function linePendingQty(line: SaleOrderPrintLine): number {
  if (line.pending_qty != null && line.pending_qty !== "") return Math.max(0, num(line.pending_qty));
  return Math.max(0, num(line.order_qty) - num(line.fulfilled_qty));
}

/** Pending ("short") lines of an order, with their qty, for the dashboard. */
export function shortLines<T extends SaleOrderPrintLine>(lines: readonly T[] | null | undefined): T[] {
  return (lines ?? []).filter((l) => !l.deleted_at && linePendingQty(l) > 0);
}

/** True when the order has both billed and pending pieces (the PDF button then asks which). */
export function orderHasBilledAndPending(lines: readonly SaleOrderPrintLine[] | null | undefined): boolean {
  const live = (lines ?? []).filter((l) => !l.deleted_at);
  return live.some((l) => lineBilledQty(l) > 0) && live.some((l) => linePendingQty(l) > 0);
}

export const SALE_ORDER_PRINT_PART_TITLE: Record<SaleOrderPrintPart, string> = {
  full: "SALE ORDER",
  pending: "SALE ORDER - PENDING ITEMS",
  billed: "SALE ORDER - BILLED ITEMS",
};

export const SALE_ORDER_PRINT_PART_FILE_SUFFIX: Record<SaleOrderPrintPart, string> = {
  full: "",
  pending: "-Pending",
  billed: "-Billed",
};

/** The order as it should print for one part: lines and totals of that part only. */
export function orderForPrintPart<O extends { sale_order_items?: SaleOrderPrintLine[] | null; [key: string]: unknown }>(
  order: O,
  part: SaleOrderPrintPart,
): O {
  if (part === "full" || !order) return order;
  const all = (order.sale_order_items ?? []).filter((l) => !l.deleted_at);
  const origValue = all.reduce((s, l) => s + num(l.line_total), 0);
  const lines = all
    .map((l) => {
      const ordered = num(l.order_qty);
      const qty = round3(part === "pending" ? linePendingQty(l) : lineBilledQty(l));
      const lineTotal = ordered > 0 ? round2((num(l.line_total) * qty) / ordered) : 0;
      return {
        ...l,
        order_qty: qty,
        fulfilled_qty: part === "billed" ? qty : 0,
        pending_qty: part === "pending" ? qty : 0,
        line_total: lineTotal,
      };
    })
    .filter((l) => num(l.order_qty) > 0);
  const partValue = lines.reduce((s, l) => s + num(l.line_total), 0);
  const ratio = origValue > 0 ? partValue / origValue : 0;
  const gross = round2(num(order.gross_amount) * ratio);
  const discount = round2(num(order.discount_amount) * ratio);
  const flat = round2(num(order.flat_discount_amount) * ratio);
  const gst = round2(num(order.gst_amount) * ratio);
  const beforeRound = round2(num(order.net_amount) - num(order.round_off)) * ratio;
  const net = Math.round(beforeRound);
  return {
    ...order,
    sale_order_items: lines,
    gross_amount: gross,
    discount_amount: discount,
    flat_discount_amount: flat,
    gst_amount: gst,
    round_off: round2(net - beforeRound),
    net_amount: net,
  };
}
