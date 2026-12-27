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
  /** Gateway payment id (Razorpay pay_…) once the shop's gateway confirmed the money. */
  paymentRef?: string | null;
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
  return parseOrderTail(lines, message.slice(head.length + SEP.length));
}

/** Total, payment, address and PIN after the item list of a saved "STORE ORDER · …" text. */
function parseOrderTail(lines: ConfirmLineInput[], rest: string): ParsedStoreOrder {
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

export type SavedLineHint = { productId?: string | null; size?: string | null };

/**
 * Reads a saved "STORE ORDER · …" text without the browser's cart (used after the payment
 * gateway confirms the money, when no browser is involved). `hints` are website_enquiries.order_lines
 * in cart order (product + size); they are used only when there is one per item.
 */
export function parseSavedStoreOrder(savedMessage: string, hints: SavedLineHint[] = []): ParsedStoreOrder | null {
  const message = stripVariantMarks(savedMessage);
  if (!isStoreOrderMessage(message)) return null;
  const body = message.slice(STORE_ORDER_PREFIX.length);
  const sepAt = body.indexOf(SEP);
  const itemsText = sepAt >= 0 ? body.slice(0, sepAt) : body;
  const items = itemsText.split("; ").map((s) => s.trim()).filter(Boolean);
  if (items.length === 0 || items.length > 60) return null;
  const useHints = hints.length === items.length;
  const lines: ConfirmLineInput[] = [];
  for (let i = 0; i < items.length; i++) {
    const m = items[i].match(/^(.+?) x(\d+)(?: @(.+))?$/);
    if (!m) return null;
    const hint = useHints ? hints[i] : null;
    const size = hint?.size ? String(hint.size).trim() : "";
    let code = m[1].trim();
    if (size && code.endsWith(` ${size}`)) code = code.slice(0, -size.length - 1).trim();
    lines.push({
      productId: hint?.productId ?? null,
      code,
      size: size && code !== m[1].trim() ? size : null,
      qty: Number(m[2]),
      priceLabel: m[3]?.trim() || null,
    });
  }
  return parseOrderTail(lines, sepAt >= 0 ? body.slice(sepAt + SEP.length) : "");
}

/** The shopper chose to pay on the shop's gateway ("Pay ₹X online"): money not confirmed yet. */
export function isOnlinePayOrder(message: string | null | undefined): boolean {
  return stripVariantMarks(String(message ?? ""))
    .split(SEP)
    .some((seg) => /^Pay .+ online$/.test(seg.trim()));
}

/** "₹1,299" style amount for WhatsApp text and the PDF. */
export function rupees(amount: number): string {
  const n = Math.round(Number(amount) * 100) / 100;
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** The order as it reads once the gateway confirmed the money: "Paid online" instead of "Pay ₹X online". */
export function withOnlinePayment(
  order: ParsedStoreOrder,
  paid: { amount: number; gateway?: string | null; paymentId?: string | null },
): ParsedStoreOrder {
  const via = paid.gateway === "phonepe" ? "PhonePe" : paid.gateway?.startsWith("razorpay") ? "Razorpay" : "";
  return {
    ...order,
    payment: `Paid online${via ? ` (${via})` : ""}`,
    paidNow: rupees(paid.amount),
    utr: null,
    paymentRef: paid.paymentId ? String(paid.paymentId).slice(0, 60) : null,
  };
}

export type ShopAlertInput = {
  customerName: string;
  customerPhone: string;
  orderRef: string;
  order: ParsedStoreOrder;
  names: Record<string, string>;
};

/** WhatsApp alert to the shop's own number: a website order was just paid online. */
export function buildShopOrderAlertText(p: ShopAlertInput): string {
  const { order } = p;
  const phone = String(p.customerPhone || "").replace(/\D/g, "");
  const items = order.lines.map((line, i) => {
    const size = line.size ? ` · Size ${line.size}` : "";
    const price = line.priceLabel ? ` · ${line.priceLabel}` : "";
    return `${i + 1}. ${lineDisplayName(line, p.names)}${size} × ${line.qty}${price}`;
  });
  const out: Array<string | null> = [
    `🛍️ *New website order - PAID*${p.orderRef ? ` (${p.orderRef})` : ""}`,
    "",
    `Customer: ${String(p.customerName || "").trim() || "Customer"}`,
    phone ? `Mobile: ${phone.length === 12 && phone.startsWith("91") ? phone.slice(2) : phone}` : null,
    "",
    ...items,
    "",
    ...order.savings,
    order.total ? `Total: ${order.total}` : null,
    order.paidNow ? `✅ ${order.payment || "Paid online"}: ${order.paidNow}` : null,
    order.dueLater ? `Balance to collect: ${order.dueLater}` : null,
    order.paymentRef ? `Payment ID: ${order.paymentRef}` : null,
    order.address ? `Deliver to: ${order.address}${order.pincode ? ` - ${order.pincode}` : ""}` : null,
    "",
    "Open Ezzy ERP → Website → Order Book to pack and bill it.",
  ];
  return out
    .filter((l) => l !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Shop's number for website order alerts: the website's WhatsApp number, else the owner's phone,
 * else the shop mobile (Settings). Null when none is a valid number or it is the shopper's own.
 */
export function shopAlertWhatsAppNumber(
  candidates: Array<string | null | undefined>,
  shopperPhone: string,
): string | null {
  const shopper = String(shopperPhone || "").replace(/\D/g, "").slice(-10);
  for (const raw of candidates) {
    let d = String(raw ?? "").replace(/\D/g, "");
    if (d.startsWith("00")) d = d.slice(2);
    if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    if (d.length < 10 || d.length > 15) continue;
    if (d.slice(-10) === shopper) return null;
    return d.length === 10 ? `91${d}` : d;
  }
  return null;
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
    order.paymentRef ? `Payment ID: ${order.paymentRef}` : null,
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
