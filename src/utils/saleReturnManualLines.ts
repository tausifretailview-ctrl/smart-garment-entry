/**
 * Manual lines on a Sale Return (Dec 2026, Tausif): wholesale shops give the customer a credit
 * note that is not for stock coming back, e.g. a scheme, a payment (cash) discount, or an old
 * product that is not on any sale bill / not in the software any more. The user types the name,
 * HSN, qty, rate and GST %. They count in the return's totals (so in the credit note) but never
 * touch stock; they are kept on the return itself in sale_returns.manual_lines (jsonb, SQL211).
 *
 * Same line shape and helpers as the Purchase Return manual lines (purchaseReturnManualLines.ts).
 */
import {
  type PurchaseReturnManualLine,
  emptyManualLine as emptyPurchaseManualLine,
  isFilledManualLine,
  manualLineTotal,
  parseManualLines as parsePurchaseManualLines,
} from "./purchaseReturnManualLines";

/**
 * A Sale Return manual line. Jan 2027 (Tausif, KS Footwear): like the product lines it can carry
 * an MRP, a Sale Rate (before discount) and a Disc %. `rate` stays the rate after the discount,
 * so totals, GST, the credit note and the dashboard read the same amount as before.
 */
export type SaleReturnManualLine = PurchaseReturnManualLine & {
  /** MRP typed by hand (optional, shown when the MRP column is on). */
  mrp?: number;
  /** Rate before the line discount. Missing on older lines: same as `rate`. */
  sale_rate?: number;
  /** Line Disc % (0 to 100). */
  disc_per?: number;
};

export { isFilledManualLine, manualLineProblem } from "./purchaseReturnManualLines";

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const clampPct = (n: unknown) => {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(100, round2(v));
};

export function emptyManualLine(defaultGstPer = 0): SaleReturnManualLine {
  return { ...emptyPurchaseManualLine(defaultGstPer), disc_per: 0 };
}

/** Sale Rate before the discount (older lines keep only `rate`). */
export function manualLineSaleRate(line: SaleReturnManualLine): number {
  return line.sale_rate != null ? Number(line.sale_rate) || 0 : Number(line.rate) || 0;
}

/** Works out the rate after Disc % and the line total. */
export function withManualLineTotal(line: SaleReturnManualLine): SaleReturnManualLine {
  const saleRate = round2(manualLineSaleRate(line));
  const disc = clampPct(line.disc_per);
  const rate = round2(saleRate * (1 - disc / 100));
  return { ...line, sale_rate: saleRate, disc_per: disc, rate, line_total: manualLineTotal(line.qty, rate) };
}

/** Reads sale_returns.manual_lines (null, array, or a JSON string), with MRP / Sale Rate / Disc %. */
export function parseManualLines(raw: unknown): SaleReturnManualLine[] {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  const base = parsePurchaseManualLines(value);
  const rows = Array.isArray(value)
    ? (value as unknown[]).filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    : [];
  return base.map((l, i) => {
    const r = rows[i] ?? {};
    const mrp = Number(r.mrp) > 0 ? round2(Number(r.mrp)) : undefined;
    const disc = clampPct(r.disc_per);
    const saleRate = Number(r.sale_rate) > 0 ? round2(Number(r.sale_rate)) : l.rate;
    return { ...l, mrp, sale_rate: saleRate, disc_per: disc };
  });
}

/** The jsonb saved on the return (no blank rows). */
export function saleReturnManualLinesForSave(lines: SaleReturnManualLine[]) {
  return lines.filter(isFilledManualLine).map((l) => ({
    id: l.id,
    description: l.description.trim(),
    hsn_code: l.hsn_code.trim() || null,
    qty: Number(l.qty) || 0,
    rate: Number(l.rate) || 0,
    gst_per: Number(l.gst_per) || 0,
    line_total: manualLineTotal(l.qty, l.rate),
    mrp: Number(l.mrp) > 0 ? round2(Number(l.mrp)) : null,
    sale_rate: round2(manualLineSaleRate(l)),
    disc_per: clampPct(l.disc_per),
  }));
}

/** As return lines for the totals (lineTotal + GST %), like the product lines. */
export function saleReturnManualLinesForTotals(lines: SaleReturnManualLine[]) {
  return lines.filter(isFilledManualLine).map((l) => ({ lineTotal: l.line_total, gstPercent: Number(l.gst_per) || 0 }));
}

/** Rows for the credit note print / dashboard, after the product rows. */
export function saleReturnManualLinesAsItems(lines: SaleReturnManualLine[]) {
  return lines.filter(isFilledManualLine).map((l) => ({
    id: l.id,
    product_name: l.description,
    size: "",
    color: null as string | null,
    barcode: null as string | null,
    hsn_code: l.hsn_code || null,
    quantity: l.qty,
    unit_price: l.rate,
    gst_percent: l.gst_per,
    line_total: manualLineTotal(l.qty, l.rate),
    mrp: Number(l.mrp) > 0 ? Number(l.mrp) : null,
    price_before_discount: clampPct(l.disc_per) > 0 ? manualLineSaleRate(l) : null,
    discount_percent: clampPct(l.disc_per) > 0 ? clampPct(l.disc_per) : null,
    is_manual: true,
  }));
}

/** True when the database has no sale_returns.manual_lines yet (SQL211 not run). */
export function isMissingSaleReturnManualLinesColumnError(err: unknown): boolean {
  const e = err as { message?: string } | null;
  const msg = String(e?.message ?? err ?? "").toLowerCase();
  return msg.includes("manual_lines") && (msg.includes("column") || msg.includes("schema cache") || msg.includes("does not exist"));
}

export const SALE_RETURN_MANUAL_LINES_SQL_MISSING_MESSAGE =
  "Manual lines need SQL211 to be run once in Supabase (adds sale_returns.manual_lines). Remove the manual lines to save without it.";
