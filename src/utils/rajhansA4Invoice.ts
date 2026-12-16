/**
 * Rajhans A4 — tax invoice in the Tally bill layout the shop's suppliers use (KRAZYKAT KNITWEAR
 * sample, Dec 2026): Sl No · ART No. · Description of Goods · HSN/SAC · Size · Quantity · Rate ·
 * Disc % · Amount (after the line's discount), then under the items a flat bill discount, SGST,
 * CGST (or IGST) and Round Off, the Total row with pieces and ₹ total, amount chargeable in words,
 * the GST table with the UPI QR, bank details and the authorised signatory. Printed twice:
 * original for the buyer, duplicate for the shop.
 *
 * Pure maths and text for the template (tested on its own). The line maths is the Krunal A4
 * reading of inclusive / exclusive bills, so both formats agree on every figure.
 */
import { normalizeGstTaxType } from "@/utils/gstRegisterUtils";
import { roundInvoiceMoney } from "@/utils/invoiceGstRateSlabs";
import { computeKrunalLines, krunalAmountInWords, type KrunalItemInput } from "@/utils/krunalA4Invoice";

export const RAJHANS_A4_COPY_LABELS = ["ORIGINAL FOR RECIPIENT", "DUPLICATE FOR SUPPLIER"] as const;

export type RajhansItemInput = KrunalItemInput & {
  /** Product Style: printed as the ART No. */
  style?: string | null;
};

export type RajhansLine = {
  sr: number;
  artNo: string;
  description: string;
  /** Description typed in the Sale Bill Qty window: printed under the product name. */
  note: string;
  hsn: string;
  size: string;
  qty: number;
  unit: string;
  /** Rate before discount: before GST, or the GST-inclusive price as entered on inclusive bills. */
  rate: number;
  /** Qty × Rate. */
  gross: number;
  /** The line's discount (0 = none). */
  discountPercent: number;
  /** Qty × Rate less the line's discount, before GST (inclusive bills: the GST inside is part of the discount). */
  amount: number;
};

/**
 * The Sale Bill keeps a description typed in the Qty window as "PRODUCT — description" in the
 * line's name. Split it so the product name and its description print on their own lines.
 */
export function rajhansSplitNote(particulars: string | null | undefined): { name: string; note: string } {
  const text = String(particulars || "").trim();
  const at = text.indexOf(" — ");
  if (at <= 0) return { name: text, note: "" };
  return { name: text.slice(0, at).trim(), note: text.slice(at + 3).trim() };
}

/** "CARLOS T SHIRT" (+ colour once, when the name does not already have it). Size has its own column. */
export function rajhansDescription(item: Pick<RajhansItemInput, "particulars" | "color">): string {
  const text = rajhansSplitNote(item.particulars).name;
  const color = String(item.color || "").trim();
  if (color && !text.toLowerCase().includes(color.toLowerCase())) return `${text} ${color}`;
  return text;
}

/** The ART No. column: the product's Style, unless the description already starts with it. */
export function rajhansArtNo(item: Pick<RajhansItemInput, "style" | "particulars">): string {
  const style = String(item.style || "").trim();
  if (!style) return "";
  const name = rajhansSplitNote(item.particulars).name.toLowerCase();
  return name === style.toLowerCase() ? "" : style;
}

const money = (n: number) => roundInvoiceMoney(n);

/**
 * Item rows and the bill totals under them. Exclusive bills: rate before discount and GST, amount
 * after the line's discount and before GST, then SGST/CGST are added under the items. Inclusive
 * bills (Rajhans, Dec 2026): the rate is the price as entered (GST included) and the amount holds
 * GST, so no GST is added under the items; the GST table still gives the taxable value and taxes.
 * `totals.discount` is a flat bill discount (in the same terms as the amounts), so
 * Amount − discount (+ GST on exclusive bills) + round off = Total.
 */
export function computeRajhansInvoice(
  items: readonly RajhansItemInput[],
  opts: {
    taxType?: string | null;
    grandTotal: number;
    saleReturnAdjust?: number;
    discount?: number;
    sellerGstin?: string | null;
    buyerGstin?: string | null;
    /** The bill's own taxable value and taxes, when it has them (include a flat bill discount). */
    taxableAmount?: number;
    cgstAmount?: number;
    sgstAmount?: number;
    igstAmount?: number;
  },
) {
  const taxType = rajhansPrintTaxType(items, opts.taxType);
  const { lines: base, slabs, isInterState: interByGstin, totals } = computeKrunalLines(items, { ...opts, taxType });
  const inclusive = taxType === "inclusive";
  const lines: RajhansLine[] = base.map((l, i) => {
    let rate = l.basicRate;
    let gross = l.gross;
    let discountPercent = l.discAmt > 0.005 ? l.discPct : 0;
    if (inclusive && l.taxPct > 0) {
      // RAJHANS school uniforms (Dec 2026): the GST inside the price is shown as the line's
      // discount. Rate 435 × 6 = 2,610, Disc 4.76 % (1 − 1/1.05), Amount 2,485.71, then
      // SGST/CGST are added under the items, so the bill still totals 5,220.
      rate = Number(items[i].rate) || 0;
      gross = money(rate * l.qty);
      if (!(gross > l.taxable)) {
        gross = l.taxable;
        rate = money(l.qty > 0 ? l.taxable / l.qty : l.taxable);
      }
      discountPercent = gross > 0.005 ? Math.round(((gross - l.taxable) / gross) * 10000) / 100 : 0;
    }
    return {
      sr: l.sr,
      artNo: rajhansArtNo(items[i]),
      description: rajhansDescription(items[i]),
      note: rajhansSplitNote(items[i].particulars).note,
      hsn: l.hsn,
      size: String(items[i].size || "").trim(),
      qty: l.qty,
      unit: l.unit,
      rate,
      gross,
      discountPercent: discountPercent > 0.005 ? discountPercent : 0,
      amount: l.taxable,
    };
  });

  const cgst = Number(opts.cgstAmount) || 0;
  const sgst = Number(opts.sgstAmount) || 0;
  const igst = Number(opts.igstAmount) || 0;
  const billTaxes = cgst + sgst + igst;
  const isInterState = billTaxes > 0.005 ? igst > 0.005 && cgst < 0.005 : interByGstin;
  const taxable = Number(opts.taxableAmount) > 0.005 ? money(Number(opts.taxableAmount)) : totals.taxable;
  const tax = billTaxes > 0.005 ? money(billTaxes) : totals.tax;
  const sumLines = (pick: (l: RajhansLine) => number) => money(lines.reduce((s, l) => s + pick(l), 0));
  const itemsAmount = sumLines((l) => l.amount);
  // Line discounts are in the lines' Amount; only a flat bill discount is left to show under them.
  // (A paisa or two of GST rounding between the lines and the bill is not a discount.)
  const leftover = totals.taxable - taxable;
  const discount = money(leftover < 0.05 ? 0 : leftover);
  // GST table per rate, scaled to the bill when a flat bill discount lowered the taxable value.
  const scale = totals.taxable > 0.005 ? taxable / totals.taxable : 1;
  const taxRows = slabs
    .filter((s) => s.gstPercent > 0 || s.gst > 0.005)
    .map((s) => ({
      rate: s.gstPercent,
      taxable: money(s.taxable * scale),
      cgst: isInterState ? 0 : money((s.gst * scale) / 2),
      sgst: isInterState ? 0 : money((s.gst * scale) / 2),
      igst: isInterState ? money(s.gst * scale) : 0,
    }));

  return {
    lines,
    isInterState,
    /** The bill's prices include GST (shown as the line discount; GST is still added below). */
    inclusive,
    taxRows,
    totals: {
      qty: totals.qty,
      gross: sumLines((l) => l.gross),
      lineDiscount: money(sumLines((l) => l.gross) - itemsAmount),
      /** Line discounts as a % of the gross (RAJHANS: the GST shown as discount, 4.76 % at 5 %). */
      lineDiscountPercent: rajhansDiscountPercent(sumLines((l) => l.gross), sumLines((l) => l.gross) - itemsAmount),
      /** Line discounts (GST shown as discount included) + the flat bill discount. */
      totalDiscount: money(sumLines((l) => l.gross) - itemsAmount + discount),
      amount: itemsAmount,
      discount,
      discountPercent: rajhansDiscountPercent(itemsAmount, discount),
      taxable,
      tax,
      igst: isInterState ? (igst > 0.005 ? money(igst) : tax) : 0,
      cgst: isInterState ? 0 : cgst > 0.005 ? money(cgst) : money(tax / 2),
      sgst: isInterState ? 0 : sgst > 0.005 ? money(sgst) : money(tax / 2),
    },
  };
}

/**
 * The GST mode the bill is printed in. Safety net for a print that is handed the wrong GST type
 * (RAJHANS INV/26-27/2, Dec 2026: an Inclusive bill printed from the Sales dashboard, whose rows
 * had no tax_type, so the shop's Exclusive default was used). Its lines are priced GST-inclusive
 * (6 × ₹435 = ₹2,610 at 5%, Qty × Rate less the line's discount = the line total), so it prints
 * as Inclusive; read as Exclusive it showed a made-up Disc 4.76 % (1 − 1/1.05) and Amount
 * 2,485.71 with SGST/CGST added under it. A real Exclusive line (line total = Qty × Rate + GST)
 * keeps the bill Exclusive.
 */
export function rajhansPrintTaxType(
  items: readonly Pick<RajhansItemInput, "qty" | "rate" | "total" | "gstPercent" | "discountPercent">[],
  taxType?: string | null,
): "inclusive" | "exclusive" | "no_gst" {
  const mode = normalizeGstTaxType(taxType);
  if (mode !== "exclusive") return mode;
  let gstLines = 0;
  for (const item of items) {
    const g = Number(item.gstPercent) || 0;
    const total = Number(item.total) || 0;
    if (!(g > 0) || !(total > 0.005)) continue;
    const disc = Math.min(100, Math.max(0, Number(item.discountPercent) || 0));
    const entered = (Number(item.rate) || 0) * (Number(item.qty) || 0) * (1 - disc / 100);
    if (!(entered > 0.005)) return mode;
    // Within a rupee (or 0.5 %) of Qty × Rate, and clearly not Qty × Rate + GST.
    const close = Math.abs(entered - total) <= Math.max(1, total * 0.005);
    if (!close || Math.abs(entered - total) >= Math.abs(entered * (1 + g / 100) - total)) return mode;
    gstLines += 1;
  }
  return gstLines > 0 ? "inclusive" : mode;
}

/** "12" for a 12 % trade discount, "12.5" for 12.5 %; null when there is no discount. */
export function rajhansDiscountPercent(amount: number, discount: number): string | null {
  if (!(discount > 0.005) || !(amount > 0.005)) return null;
  const pct = Math.round((discount / amount) * 10000) / 100;
  return String(pct);
}

/** One unit for the Total row ("78 Pcs") when every line uses it; otherwise the bare count. */
export function rajhansTotalQtyUnit(lines: readonly Pick<RajhansLine, "unit">[]): string {
  const units = new Set(lines.map((l) => l.unit));
  return units.size === 1 ? [...units][0] : "";
}

/** "INR Ten Thousand Four Hundred Thirty Seven Only" (Tally wording, Indian system). */
export function rajhansAmountInWords(amount: number): string {
  const upper = krunalAmountInWords(amount).replace(/^(MINUS )?RUPEES /, "$1");
  const title = upper
    .toLowerCase()
    .split(" ")
    .map((w) => (w === "and" || w === "paise" ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
  return `INR ${title}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The Udyam registration number typed into the shop address ("…KALYAN (EAST). UDYAM NO :
 * UDYAM-MH-33-0851058") is taken out of the address and printed after the GSTIN instead.
 */
export function rajhansSplitUdyam(address?: string | null): { address: string; udyam: string } {
  const text = String(address || "");
  const labelled = /[\s,;.|-]*\bUDYAM\s*(?:REG(?:ISTRATION)?\.?\s*)?(?:NO\.?|NUMBER)?\s*[:.-]?\s*(UDYAM-[A-Z]{2}-\d{2}-\d{5,8})\b/i;
  const bare = /[\s,;|-]*\b(UDYAM-[A-Z]{2}-\d{2}-\d{5,8})\b/i;
  const m = labelled.exec(text) || bare.exec(text);
  if (!m) return { address: text.trim(), udyam: "" };
  const rest = (text.slice(0, m.index) + text.slice(m.index + m[0].length))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/^[\s,;.]+|[\s,;.]+$/g, "");
  return { address: rest, udyam: m[1].toUpperCase() };
}

/** Disc % column: "12", "12.5"; "" for no discount. */
export function rajhansDiscText(pct: number): string {
  if (!(pct > 0.005)) return "";
  return String(Math.round(pct * 100) / 100);
}

/** "1-Dec-26", as Tally prints dates; "" when there is no date. */
export function rajhansDate(d?: Date | string | null): string {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getDate()}-${MONTHS[date.getMonth()]}-${String(date.getFullYear()).slice(-2)}`;
}

/**
 * Item rows: ~5 mm for one line of description, +3.6 mm per extra wrapped line (≈40 chars);
 * a typed description under the name adds its own lines.
 */
export function estimateRajhansRowMm(description: string, note = ""): number {
  const noteLines = String(note || "").trim() ? Math.ceil(String(note).trim().length / 45) : 0;
  const lines = Math.max(1, Math.ceil(String(description || "").length / 40)) + noteLines;
  return 5 + (lines - 1) * 3.6;
}
