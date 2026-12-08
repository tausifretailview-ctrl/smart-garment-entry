/**
 * Rajhans A4 — tax invoice in the Tally bill layout the shop's suppliers use (KRAZYKAT KNITWEAR
 * sample, Dec 2026): Sl No · ART No. · Description of Goods · HSN/SAC · Size · Quantity · Rate · per ·
 * Amount, then under the items "Less : Trade Discount 12 %", SGST, CGST (or IGST) and Round Off,
 * the Total row with pieces and ₹ total, amount chargeable in words, the GST table with the UPI
 * QR, bank details and the authorised signatory.
 *
 * Pure maths and text for the template (tested on its own). The line maths is the Krunal A4
 * reading of inclusive / exclusive bills, so both formats agree on every figure.
 */
import { roundInvoiceMoney } from "@/utils/invoiceGstRateSlabs";
import { computeKrunalLines, krunalAmountInWords, type KrunalItemInput } from "@/utils/krunalA4Invoice";

export const RAJHANS_A4_COPY_LABELS = ["ORIGINAL FOR RECIPIENT"] as const;

export type RajhansItemInput = KrunalItemInput & {
  /** Product Style: printed as the ART No. */
  style?: string | null;
};

export type RajhansLine = {
  sr: number;
  artNo: string;
  description: string;
  hsn: string;
  size: string;
  qty: number;
  unit: string;
  /** Rate before discount and before GST. */
  rate: number;
  /** Qty × Rate. */
  amount: number;
};

/** "CARLOS T SHIRT" (+ colour once, when the name does not already have it). Size has its own column. */
export function rajhansDescription(item: Pick<RajhansItemInput, "particulars" | "color">): string {
  const text = String(item.particulars || "").trim();
  const color = String(item.color || "").trim();
  if (color && !text.toLowerCase().includes(color.toLowerCase())) return `${text} ${color}`;
  return text;
}

/** The ART No. column: the product's Style, unless the description already starts with it. */
export function rajhansArtNo(item: Pick<RajhansItemInput, "style" | "particulars">): string {
  const style = String(item.style || "").trim();
  if (!style) return "";
  const name = String(item.particulars || "").trim().toLowerCase();
  return name === style.toLowerCase() ? "" : style;
}

const money = (n: number) => roundInvoiceMoney(n);

/**
 * Item rows (rate and amount before discount and GST) and the bill totals under them. The
 * trade discount is every reduction between the items' amount and the taxable value (line
 * discounts and a flat bill discount alike), so Amount − discount + GST + round off = Total.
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
  const { lines: base, slabs, isInterState: interByGstin, totals } = computeKrunalLines(items, opts);
  const lines: RajhansLine[] = base.map((l, i) => ({
    sr: l.sr,
    artNo: rajhansArtNo(items[i]),
    description: rajhansDescription(items[i]),
    hsn: l.hsn,
    size: String(items[i].size || "").trim(),
    qty: l.qty,
    unit: l.unit,
    rate: l.basicRate,
    amount: l.gross,
  }));

  const cgst = Number(opts.cgstAmount) || 0;
  const sgst = Number(opts.sgstAmount) || 0;
  const igst = Number(opts.igstAmount) || 0;
  const billTaxes = cgst + sgst + igst;
  const isInterState = billTaxes > 0.005 ? igst > 0.005 && cgst < 0.005 : interByGstin;
  const taxable = Number(opts.taxableAmount) > 0.005 ? money(Number(opts.taxableAmount)) : totals.taxable;
  const tax = billTaxes > 0.005 ? money(billTaxes) : totals.tax;
  const discount = money(Math.max(0, totals.gross - taxable));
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
    taxRows,
    totals: {
      qty: totals.qty,
      amount: totals.gross,
      discount,
      discountPercent: rajhansDiscountPercent(totals.gross, discount),
      taxable,
      tax,
      igst: isInterState ? (igst > 0.005 ? money(igst) : tax) : 0,
      cgst: isInterState ? 0 : cgst > 0.005 ? money(cgst) : money(tax / 2),
      sgst: isInterState ? 0 : sgst > 0.005 ? money(sgst) : money(tax / 2),
    },
  };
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

/** "1-Dec-26", as Tally prints dates; "" when there is no date. */
export function rajhansDate(d?: Date | string | null): string {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getDate()}-${MONTHS[date.getMonth()]}-${String(date.getFullYear()).slice(-2)}`;
}

/** Item rows: ~5 mm for one line of description, +3.6 mm per extra wrapped line (≈40 chars). */
export function estimateRajhansRowMm(description: string): number {
  const lines = Math.max(1, Math.ceil(String(description || "").length / 40));
  return 5 + (lines - 1) * 3.6;
}
