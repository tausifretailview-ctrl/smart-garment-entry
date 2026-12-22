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
  isFilledManualLine,
  manualLineTotal,
} from "./purchaseReturnManualLines";

export type SaleReturnManualLine = PurchaseReturnManualLine;

export {
  emptyManualLine,
  isFilledManualLine,
  manualLineProblem,
  parseManualLines,
  withManualLineTotal,
} from "./purchaseReturnManualLines";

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
