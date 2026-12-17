/**
 * Website order → WhatsApp confirmation to the shopper (storefront-order-whatsapp, Dec 2026).
 *
 * Pure helpers (no Deno / network) so vitest can check them. The edge function never trusts the
 * order the browser sends: the browser repeats the cart lines, and they are only used when they
 * rebuild the exact "STORE ORDER · …" text already saved in website_enquiries. Totals, payment,
 * address and PIN are read back from that saved text.
 */

export type ConfirmLineInput = {
  productId?: string | null;
  code: string;
  size?: string | null;
  qty: number;
  priceLabel?: string | null;
};

export type ParsedStoreOrder = {
  lines: ConfirmLineInput[];
  savings: string[];
  total: string | null;
  payment: string | null;
  paidNow: string | null;
  dueLater: string | null;
  utr: string | null;
  address: string | null;
  pincode: string | null;
};

const STORE_ORDER_PREFIX = "STORE ORDER · ";
const SEP = " · ";

/** Same text as ellaOrderLinesText in src/storefront/ellaOrder.ts. */
export function storeOrderLinesText(lines: ConfirmLineInput[]): string {
  return lines
    .map((line) => {
      const size = line.size ? ` ${line.size}` : "";
      const price = line.priceLabel ? ` @${line.priceLabel}` : "";
      return `${line.code}${size} x${line.qty}${price}`;
    })
    .join("; ");
}

/** Saved enquiry text without the hidden "[v:uuid]" size marks. */
export function stripVariantMarks(message: string): string {
  return String(message || "")
    .replace(/\s*\[v:[0-9a-f-]{36}\]/gi, "")
    .trim();
}

export function isStoreOrderMessage(message: string | null | undefined): boolean {
  return String(message || "").startsWith(STORE_ORDER_PREFIX);
}

/** Null when the lines from the browser do not rebuild the saved order text exactly. */
export function parseStoreOrder(savedMessage: string, lines: ConfirmLineInput[]): ParsedStoreOrder | null {
  const message = stripVariantMarks(savedMessage);
  if (!isStoreOrderMessage(message) || !Array.isArray(lines) || lines.length === 0 || lines.length > 60) return null;
  for (const line of lines) {
    if (!line || typeof line.code !== "string" || !line.code.trim()) return null;
    if (!Number.isInteger(line.qty) || line.qty <= 0 || line.qty > 100000) return null;
  }
  const head = STORE_ORDER_PREFIX + storeOrderLinesText(lines);
  if (message !== head && !message.startsWith(head + SEP)) return null;

  const parsed: ParsedStoreOrder = {
    lines,
    savings: [],
    total: null,
    payment: null,
    paidNow: null,
    dueLater: null,
    utr: null,
    address: null,
    pincode: null,
  };
  const rest = message.slice(head.length + SEP.length);
  if (!rest) return parsed;
  // The address is the only free text: everything from "Ship: " up to " · PIN " belongs to it.
  const shipAt = rest.indexOf("Ship: ");
  const before = shipAt >= 0 ? rest.slice(0, shipAt) : rest;
  for (const seg of before.split(SEP).map((s) => s.trim()).filter(Boolean)) {
    if (seg.startsWith("Total ")) parsed.total = seg.slice(6).trim();
    else if (seg.startsWith("Pay ")) parsed.payment = seg.slice(4).trim();
    else if (seg.startsWith("Paid now ")) parsed.paidNow = seg.slice(9).trim();
    else if (seg.startsWith("Due later ")) parsed.dueLater = seg.slice(10).trim();
    else if (seg.startsWith("UTR ")) parsed.utr = seg.slice(4).trim();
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
  } else {
    const pin = before.split(SEP).find((s) => s.startsWith("PIN "));
    if (pin) parsed.pincode = pin.slice(4).trim();
  }
  return parsed;
}

/** Amount in a price label such as "₹1,299" or "Rs 1299.50"; null when there is none. */
export function priceFromLabel(label: string | null | undefined): number | null {
  const m = String(label || "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** "EN-261217-03" style reference shown on the website's thank-you screen. */
export function cleanOrderRef(raw: unknown): string {
  const ref = String(raw ?? "").trim();
  return /^[A-Z]{2,4}-\d{6}-\d{1,4}$/.test(ref) ? ref : "";
}

/** WhatsApp number for the shopper: 10-digit Indian mobiles get 91 in front. */
export function shopperWhatsAppNumber(rawDigits: string): string {
  let d = String(rawDigits || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) return `91${d}`;
  return d;
}

export type ConfirmTextInput = {
  shopName: string;
  shopPhone?: string | null;
  customerName: string;
  orderRef: string;
  order: ParsedStoreOrder;
  names: Record<string, string>;
};

export function lineDisplayName(line: ConfirmLineInput, names: Record<string, string>): string {
  const name = line.productId ? names[line.productId] : "";
  return name && name.trim() && name.trim() !== line.code ? `${name.trim()} (${line.code})` : line.code;
}

/** The WhatsApp text that goes with the PDF. */
export function buildOrderConfirmText(p: ConfirmTextInput): string {
  const { order } = p;
  const first = String(p.customerName || "").trim().split(/\s+/)[0] || "";
  const lines = order.lines.map((line, i) => {
    const size = line.size ? ` · Size ${line.size}` : "";
    const price = line.priceLabel ? ` · ${line.priceLabel}` : "";
    return `${i + 1}. ${lineDisplayName(line, p.names)}${size} × ${line.qty}${price}`;
  });
  const out: Array<string | null> = [
    `Hi ${first || "there"}, thank you for your order with *${p.shopName || "us"}*.`,
    "",
    `*Order confirmed${p.orderRef ? ` - ${p.orderRef}` : ""}*`,
    ...lines,
    "",
    ...order.savings,
    order.total ? `Total: ${order.total}` : null,
    order.payment ? `Payment: ${order.payment}` : null,
    order.paidNow ? `Paid now: ${order.paidNow}` : null,
    order.dueLater ? `Balance: ${order.dueLater}` : null,
    order.utr ? `UPI ref: ${order.utr}` : null,
    order.address ? `Deliver to: ${order.address}${order.pincode ? ` - ${order.pincode}` : ""}` : null,
    "",
    "Your order confirmation PDF is attached. We will message you when it is packed and sent.",
    p.shopPhone ? `For any help call ${p.shopPhone}.` : null,
  ];
  return out
    .filter((l) => l !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The PDF fonts are WinAnsi only: ₹ becomes "Rs.", other non-Latin letters are dropped. */
export function pdfSafe(text: string | null | undefined): string {
  return String(text ?? "")
    .replace(/₹\s?/g, "Rs. ")
    .replace(/[×]/g, "x")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
