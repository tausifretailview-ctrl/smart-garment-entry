/**
 * Website → Order Book (Dec 2026, SQL 190).
 *
 * A website checkout is saved as a website_enquiries row (kind 'order', message
 * "STORE ORDER · …"). It holds its stock (order_lines) while the status is new (Booked) or
 * contacted (Payment approved); Billed (converted) and Cancelled (closed) let it go.
 * Dec 2026: the shop first presses "Approve payment" once the money is seen in the bank (new →
 * contacted). Only then can it make the bill (POS "Make bill"), which takes the stock out; saving
 * that bill marks the order Billed (mark_website_order_billed).
 */
import { enquiryMessageForDisplay } from "@/lib/storefrontVariantSummary";
import type { WebsiteEnquiry, WebsiteEnquiryStatus, WebsiteOrderLine } from "@/lib/websiteTypes";

export const STORE_ORDER_PREFIX = "STORE ORDER · ";
const SEP = " · ";

/** Order Book row: a website checkout, also old ones saved before kind 'order' existed. */
export function isWebsiteOrder(row: { kind?: string | null; message?: string | null }): boolean {
  if (row.kind === "order") return true;
  return enquiryMessageForDisplay(row.message).startsWith(STORE_ORDER_PREFIX);
}

export const ORDER_STATUS_LABEL: Record<WebsiteEnquiryStatus, string> = {
  new: "Booked",
  contacted: "Payment approved",
  converted: "Billed",
  closed: "Cancelled",
};

/** Booked order whose payment the shop has not approved yet (no bill allowed). */
export function orderNeedsApproval(status: WebsiteEnquiryStatus | string | null | undefined): boolean {
  return status === "new";
}

/** Payment approved: ready for Make bill. */
export function orderReadyToBill(status: WebsiteEnquiryStatus | string | null | undefined): boolean {
  return status === "contacted";
}

/** Statuses that still hold stock. */
export function orderHoldsStock(status: WebsiteEnquiryStatus | string | null | undefined): boolean {
  return status === "new" || status === "contacted";
}

export type ParsedOrderLine = { text: string; qty: number; price: string | null };

export type ParsedWebsiteOrder = {
  lines: ParsedOrderLine[];
  savings: string[];
  total: string | null;
  payment: string | null;
  paidNow: string | null;
  dueLater: string | null;
  utr: string | null;
  address: string | null;
  pincode: string | null;
};

/** Reads the "STORE ORDER · …" text the website saved (see buildEllaOrderMessage). */
export function parseWebsiteOrderMessage(raw: string | null | undefined): ParsedWebsiteOrder {
  const parsed: ParsedWebsiteOrder = {
    lines: [],
    savings: [],
    total: null,
    payment: null,
    paidNow: null,
    dueLater: null,
    utr: null,
    address: null,
    pincode: null,
  };
  const message = enquiryMessageForDisplay(raw);
  if (!message.startsWith(STORE_ORDER_PREFIX)) return parsed;
  const body = message.slice(STORE_ORDER_PREFIX.length);
  const firstSep = body.indexOf(SEP);
  const linesText = firstSep >= 0 ? body.slice(0, firstSep) : body;
  const rest = firstSep >= 0 ? body.slice(firstSep + SEP.length) : "";

  for (const part of linesText.split("; ").map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(.*?) x(\d+)(?: @(.*))?$/);
    if (m) parsed.lines.push({ text: m[1].trim(), qty: Number(m[2]), price: m[3]?.trim() || null });
    else parsed.lines.push({ text: part, qty: 1, price: null });
  }

  // The address is the only free text: everything from "Ship: " up to " · PIN " belongs to it.
  const shipAt = rest.indexOf("Ship: ");
  const before = shipAt >= 0 ? rest.slice(0, shipAt) : rest;
  for (const seg of before.split(SEP).map((s) => s.trim()).filter(Boolean)) {
    if (seg.startsWith("Total ")) parsed.total = seg.slice(6).trim();
    else if (seg.startsWith("Pay ")) parsed.payment = seg.slice(4).trim();
    else if (seg.startsWith("Paid now ")) parsed.paidNow = seg.slice(9).trim();
    else if (seg.startsWith("Due later ")) parsed.dueLater = seg.slice(10).trim();
    else if (seg.startsWith("UTR ")) parsed.utr = seg.slice(4).trim();
    else if (seg.startsWith("PIN ")) parsed.pincode = seg.slice(4).trim();
    else if (seg.startsWith("Code ") || seg.startsWith("Points ")) parsed.savings.push(seg);
  }
  if (shipAt >= 0) {
    let ship = rest.slice(shipAt + 6);
    const pinAt = ship.lastIndexOf(" · PIN ");
    if (pinAt >= 0) {
      parsed.pincode = ship.slice(pinAt + 7).trim().replace(/…$/, "") || null;
      ship = ship.slice(0, pinAt);
    }
    parsed.address = ship.trim() || null;
  }
  return parsed;
}

function cleanLines(raw: unknown): WebsiteOrderLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((l) => {
      const line = (l ?? {}) as Record<string, unknown>;
      return {
        variant_id: typeof line.variant_id === "string" ? line.variant_id : null,
        product_id: typeof line.product_id === "string" ? line.product_id : null,
        qty: Math.max(0, Math.floor(Number(line.qty) || 0)),
        reserved: line.reserved !== false,
      };
    })
    .filter((l) => l.variant_id && l.qty > 0);
}

/** Lines of one order that hold stock while the order is open (sizes not made to order). */
export function heldOrderLines(row: { order_lines?: unknown }): Array<{ variant_id: string; qty: number }> {
  return cleanLines(row.order_lines)
    .filter((l) => l.reserved)
    .map((l) => ({ variant_id: l.variant_id!, qty: l.qty }));
}

/** Pieces held per size by the open orders in `rows`. */
export function reservedQtyByVariant(
  rows: Array<Pick<WebsiteEnquiry, "status" | "order_lines">>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    if (!orderHoldsStock(row.status)) continue;
    for (const line of cleanLines(row.order_lines)) {
      if (!line.reserved) continue;
      out[line.variant_id!] = (out[line.variant_id!] ?? 0) + line.qty;
    }
  }
  return out;
}

/** Stock note for one order row. */
export function orderStockNote(row: Pick<WebsiteEnquiry, "status" | "order_lines">): {
  tone: "amber" | "slate" | "emerald";
  text: string;
} {
  const held = cleanLines(row.order_lines).filter((l) => l.reserved).reduce((s, l) => s + l.qty, 0);
  if (row.status === "converted") return { tone: "emerald", text: "Billed · stock taken out by the bill" };
  if (row.status === "closed") return { tone: "slate", text: "Cancelled · stock free again" };
  const pcs = `${held} pc${held === 1 ? "" : "s"}`;
  if (held > 0 && row.status === "contacted")
    return { tone: "amber", text: `${pcs} held · make bill to take stock out` };
  if (held > 0) return { tone: "amber", text: `${pcs} held for this order` };
  return { tone: "slate", text: "Stock not held (older order)" };
}

/** Qty to bill per variant id (from order_lines), for POS Make bill. */
export function orderQtyByVariant(row: Pick<WebsiteEnquiry, "order_lines">): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of cleanLines(row.order_lines)) {
    out[line.variant_id!] = (out[line.variant_id!] ?? 0) + line.qty;
  }
  return out;
}

type PaymentShareRow = Pick<
  WebsiteEnquiry,
  "customer_name" | "customer_phone" | "message" | "status" | "online_paid_amount" | "online_payment_id"
> & { orderDate?: string | null };

function rupees(value: number): string {
  return `₹${value.toLocaleString("en-IN")}`;
}

/** Strips the shop-side "(not checked …)" note from the saved payment text. */
function cleanPaymentText(payment: string | null): string | null {
  if (!payment) return null;
  return payment.replace(/\s*\(not checked[^)]*\)\s*$/i, "").trim() || null;
}

function paymentDetailLines(row: PaymentShareRow, order: ParsedWebsiteOrder): string[] {
  const out: string[] = [];
  if (order.total) out.push(`Order total: ${order.total}`);
  const payment = cleanPaymentText(order.payment);
  if (payment) out.push(`Payment: ${payment}`);
  if (order.paidNow) out.push(`Paid: ${order.paidNow}`);
  const online = Number(row.online_paid_amount) || 0;
  if (online > 0) out.push(`Paid online: ${rupees(online)}${row.online_payment_id ? ` (${row.online_payment_id})` : ""}`);
  if (order.dueLater) out.push(`Due: ${order.dueLater}`);
  if (order.utr) out.push(`UTR: ${order.utr}`);
  return out;
}

function itemLines(order: ParsedWebsiteOrder): string[] {
  return order.lines.map((l) => `• ${l.text} × ${l.qty}${l.price ? ` @ ${l.price}` : ""}`);
}

/**
 * WhatsApp text with one website order's payment details, to forward to any chat (owner,
 * accountant, staff) so they can match the money in the bank.
 */
export function websiteOrderPaymentShareText(row: PaymentShareRow, shopName?: string | null): string {
  const order = parseWebsiteOrderMessage(row.message);
  const parts: string[] = [`*Website order payment${shopName ? ` · ${shopName}` : ""}*`];
  if (row.orderDate) parts.push(`Order date: ${row.orderDate}`);
  parts.push(`Customer: ${row.customer_name}${row.customer_phone ? ` (${row.customer_phone})` : ""}`);
  const items = itemLines(order);
  if (items.length) parts.push("", "Items:", ...items);
  const pay = paymentDetailLines(row, order);
  if (pay.length) parts.push("", ...pay);
  parts.push("", `Status: ${ORDER_STATUS_LABEL[row.status as WebsiteEnquiryStatus] ?? row.status}`);
  return parts.join("\n");
}

/**
 * WhatsApp text to the shopper about their payment. Before the shop approves the payment it says
 * the payment is being checked; after approval (or once billed) it confirms the payment.
 */
export function websiteOrderCustomerPaymentText(row: PaymentShareRow, shopName?: string | null): string {
  const order = parseWebsiteOrderMessage(row.message);
  const from = shopName ? ` from ${shopName}` : "";
  const confirmed = row.status === "contacted" || row.status === "converted";
  const cancelled = row.status === "closed";
  const head = cancelled
    ? `Hi ${row.customer_name}, this is about your website order${from}. Your order has been cancelled.`
    : confirmed
      ? `Hi ${row.customer_name}, thank you for your website order${from}. We have received your payment.`
      : `Hi ${row.customer_name}, thank you for your website order${from}. We have your order and are checking your payment.`;
  const parts: string[] = [head];
  const items = itemLines(order);
  if (items.length) parts.push("", "Items:", ...items);
  const pay = paymentDetailLines(row, order);
  if (pay.length) parts.push("", ...pay);
  return parts.join("\n");
}

/** One ordered piece to show in Order Book: variant id (or barcode for older orders) and qty. */
export type WebsiteOrderPieceRef = { variantId: string | null; barcode: string | null; qty: number };

/**
 * Pieces of an order in cart order, so the shop can check photo and barcode before billing
 * (Tausif, 21 Dec 2026). Order lines (SQL 190) first; older orders fall back to booked pieces.
 */
export function websiteOrderPieceRefs(
  row: Pick<WebsiteEnquiry, "barcode" | "booked_pieces"> & Partial<Pick<WebsiteEnquiry, "order_lines">>,
): WebsiteOrderPieceRef[] {
  const lines = cleanLines(row.order_lines);
  if (lines.length > 0) {
    const out: WebsiteOrderPieceRef[] = [];
    for (const line of lines) {
      const hit = out.find((p) => p.variantId === line.variant_id);
      if (hit) hit.qty += line.qty;
      else out.push({ variantId: line.variant_id, barcode: null, qty: line.qty });
    }
    return out;
  }
  const pieces = Array.isArray(row.booked_pieces) ? row.booked_pieces : [];
  const out: WebsiteOrderPieceRef[] = [];
  for (const piece of pieces) {
    const variantId = String(piece?.variant_id ?? "").trim() || null;
    const barcode = String(piece?.barcode ?? "").trim() || null;
    if (!variantId && !barcode) continue;
    if (out.some((p) => (variantId && p.variantId === variantId) || (!variantId && barcode && p.barcode === barcode))) continue;
    out.push({ variantId, barcode, qty: 1 });
  }
  const single = String(row.barcode ?? "").trim();
  if (out.length === 0 && single) out.push({ variantId: null, barcode: single, qty: 1 });
  return out;
}
