/**
 * A4 "Order Confirmation" PDF for a website order (storefront-order-whatsapp).
 * pdf-lib is passed in, so the edge function uses the esm.sh build and tests use the npm one.
 */
import {
  type ConfirmLineInput,
  lineDisplayName,
  type ParsedStoreOrder,
  pdfSafe,
  priceFromLabel,
} from "./storefrontOrderConfirm.ts";

export type OrderPdfInput = {
  shopName: string;
  shopAddress?: string;
  shopPhone?: string;
  shopGst?: string;
  shopEmail?: string;
  customerName: string;
  customerPhone: string;
  orderRef: string;
  orderDate: Date;
  order: ParsedStoreOrder;
  names: Record<string, string>;
};

// deno-lint-ignore no-explicit-any
type PdfLib = any;

function money(n: number): string {
  const whole = Number.isInteger(n);
  return `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function istDate(d: Date): string {
  const ist = new Date(d.getTime() + 330 * 60_000);
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const hh = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, "0");
  const h12 = hh % 12 || 12;
  return `${dd}-${mm}-${ist.getUTCFullYear()} ${h12}:${min} ${hh < 12 ? "AM" : "PM"}`;
}

/** Splits text to lines that fit `width` at `size`. */
// deno-lint-ignore no-explicit-any
function wrap(font: any, text: string, size: number, width: number): string[] {
  const words = pdfSafe(text).split(" ").filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= width) cur = next;
    else {
      if (cur) out.push(cur);
      cur = w;
      while (font.widthOfTextAtSize(cur, size) > width && cur.length > 1) {
        let cut = cur.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(cur.slice(0, cut), size) > width) cut--;
        out.push(cur.slice(0, cut));
        cur = cur.slice(cut);
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

export async function buildOrderConfirmPdf(lib: PdfLib, p: OrderPdfInput): Promise<string> {
  const { PDFDocument, StandardFonts, rgb } = lib;
  const doc = await PDFDocument.create();
  doc.setTitle(`Order ${p.orderRef || ""} - ${pdfSafe(p.shopName)}`.trim());
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28;
  const H = 841.89;
  const M = 40;
  const black = rgb(0.1, 0.1, 0.1);
  const grey = rgb(0.45, 0.45, 0.45);
  const line = rgb(0.75, 0.75, 0.75);
  const head = rgb(0.93, 0.93, 0.93);

  let page = doc.addPage([W, H]);
  let y = H - M;

  // deno-lint-ignore no-explicit-any
  const text = (s: string, x: number, yy: number, size = 10, f: any = font, color = black) =>
    page.drawText(pdfSafe(s), { x, y: yy, size, font: f, color });
  // deno-lint-ignore no-explicit-any
  const right = (s: string, xRight: number, yy: number, size = 10, f: any = font) => {
    const t = pdfSafe(s);
    page.drawText(t, { x: xRight - f.widthOfTextAtSize(t, size), y: yy, size, font: f, color: black });
  };
  const hr = (yy: number) =>
    page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.7, color: line });

  // Shop header
  const shop = pdfSafe(p.shopName) || "Order Confirmation";
  const shopSize = 18;
  page.drawText(shop, { x: (W - bold.widthOfTextAtSize(shop, shopSize)) / 2, y, size: shopSize, font: bold, color: black });
  y -= 16;
  const sub = [p.shopAddress, [p.shopPhone ? `Ph: ${p.shopPhone}` : "", p.shopEmail].filter(Boolean).join("  |  "), p.shopGst ? `GSTIN: ${p.shopGst}` : ""]
    .filter(Boolean) as string[];
  for (const s of sub) {
    for (const l of wrap(font, s, 9, W - 2 * M)) {
      page.drawText(l, { x: (W - font.widthOfTextAtSize(l, 9)) / 2, y, size: 9, font, color: grey });
      y -= 12;
    }
  }
  y -= 4;
  hr(y);
  y -= 22;
  const title = "ORDER CONFIRMATION";
  page.drawText(title, { x: (W - bold.widthOfTextAtSize(title, 13)) / 2, y, size: 13, font: bold, color: black });
  y -= 22;

  // Order + customer block
  const topY = y;
  text("Order No:", M, y, 10, bold);
  text(p.orderRef || "-", M + 60, y);
  y -= 14;
  text("Date:", M, y, 10, bold);
  text(istDate(p.orderDate), M + 60, y);
  y -= 14;
  text("Source:", M, y, 10, bold);
  text("Website order", M + 60, y);
  let ry = topY;
  const cx = W / 2 + 10;
  text("Customer:", cx, ry, 10, bold);
  text(p.customerName, cx + 62, ry);
  ry -= 14;
  text("Mobile:", cx, ry, 10, bold);
  text(p.customerPhone, cx + 62, ry);
  ry -= 14;
  if (p.order.address) {
    text("Deliver to:", cx, ry, 10, bold);
    const addr = `${p.order.address}${p.order.pincode ? ` - ${p.order.pincode}` : ""}`;
    for (const l of wrap(font, addr, 9, W - M - cx - 62)) {
      text(l, cx + 62, ry, 9);
      ry -= 12;
    }
  }
  y = Math.min(y, ry) - 16;

  // Items table
  const cols = { sn: M + 6, item: M + 30, size: 310, qty: 355, rate: 420, amt: W - M - 6 };
  const drawHead = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: head });
    text("#", cols.sn, y, 9, bold);
    text("Item", cols.item, y, 9, bold);
    text("Size", cols.size, y, 9, bold);
    right("Qty", cols.qty + 20, y, 9, bold);
    right("Rate", cols.rate + 30, y, 9, bold);
    right("Amount", cols.amt, y, 9, bold);
    y -= 22;
  };
  drawHead();

  let totalQty = 0;
  let itemsAmount = 0;
  let allPriced = true;
  p.order.lines.forEach((ln: ConfirmLineInput, i: number) => {
    const nameLines = wrap(font, lineDisplayName(ln, p.names), 9, cols.size - cols.item - 8);
    const rowH = Math.max(1, nameLines.length) * 12 + 9;
    if (y - rowH < 160) {
      page = doc.addPage([W, H]);
      y = H - M;
      drawHead();
    }
    const rate = priceFromLabel(ln.priceLabel);
    const amt = rate == null ? null : rate * ln.qty;
    totalQty += ln.qty;
    if (amt == null) allPriced = false;
    else itemsAmount += amt;
    text(String(i + 1), cols.sn, y, 9);
    nameLines.forEach((l, k) => text(l, cols.item, y - k * 12, 9));
    text(ln.size || "-", cols.size, y, 9);
    right(String(ln.qty), cols.qty + 20, y, 9);
    right(rate == null ? "-" : money(rate), cols.rate + 30, y, 9);
    right(amt == null ? "-" : money(amt), cols.amt, y, 9);
    y -= rowH;
    page.drawLine({ start: { x: M, y: y + 9 }, end: { x: W - M, y: y + 9 }, thickness: 0.4, color: line });
  });

  // Totals
  if (y < 230) {
    page = doc.addPage([W, H]);
    y = H - M;
  }
  y -= 8;
  const lx = 330;
  const row = (label: string, value: string, strong = false) => {
    text(label, lx, y, 10, strong ? bold : font);
    right(value, cols.amt, y, 10, strong ? bold : font);
    y -= 15;
  };
  row("Total Qty", String(totalQty));
  if (allPriced && p.order.savings.length) row("Items value", money(itemsAmount));
  for (const s of p.order.savings) {
    const m = s.match(/^(.*?)\s(-.*)$/);
    row(m ? m[1] : s, m ? m[2] : "");
  }
  if (p.order.total) row("Order Total", p.order.total, true);
  else if (allPriced) row("Order Total", money(itemsAmount), true);
  y -= 4;
  hr(y + 8);
  y -= 8;
  if (p.order.payment) row("Payment", p.order.payment);
  if (p.order.paidNow) row("Paid now", p.order.paidNow);
  if (p.order.dueLater) row("Balance due", p.order.dueLater, true);
  if (p.order.utr) row("UPI ref", p.order.utr);
  if (p.order.paymentRef) row("Payment ID", p.order.paymentRef);

  // Footer
  y = Math.min(y - 20, 90);
  hr(y + 12);
  const notes = [
    "Thank you for shopping with us. This is a confirmation of your website order.",
    "The final GST bill will be sent with your parcel.",
  ];
  for (const n of notes) {
    page.drawText(pdfSafe(n), { x: (W - font.widthOfTextAtSize(pdfSafe(n), 9)) / 2, y, size: 9, font, color: grey });
    y -= 12;
  }

  return await doc.saveAsBase64();
}
