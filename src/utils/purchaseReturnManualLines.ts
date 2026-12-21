/**
 * Manual lines on a Purchase Return (Dec 2026, Tausif): wholesale shops send the supplier a
 * debit note for things that are not stock, e.g. a scheme, a discount, or a CM given to a
 * customer against the supplier. The user types the name, HSN, qty, rate and GST %.
 * They count in the return's totals but never touch stock; they are kept on the return
 * itself in purchase_returns.manual_lines (jsonb, SQL207).
 */

export interface PurchaseReturnManualLine {
  id: string;
  description: string;
  hsn_code: string;
  qty: number;
  rate: number;
  gst_per: number;
  line_total: number;
}

const toPaise = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

let seq = 0;
export function newManualLineId(): string {
  seq += 1;
  return `manual-${Date.now().toString(36)}-${seq}`;
}

export function emptyManualLine(defaultGstPer = 0): PurchaseReturnManualLine {
  return { id: newManualLineId(), description: "", hsn_code: "", qty: 1, rate: 0, gst_per: defaultGstPer, line_total: 0 };
}

/** Line value before GST (rates are typed like the product lines: before GST unless the return is GST Inclusive). */
export function manualLineTotal(qty: number, rate: number): number {
  return toPaise((Number(qty) || 0) * (Number(rate) || 0));
}

export function withManualLineTotal(line: PurchaseReturnManualLine): PurchaseReturnManualLine {
  return { ...line, line_total: manualLineTotal(line.qty, line.rate) };
}

/** Reads purchase_returns.manual_lines (null, array, or a JSON string) into lines. */
export function parseManualLines(raw: unknown): PurchaseReturnManualLine[] {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => {
      const qty = Number(r.qty) || 0;
      const rate = Number(r.rate) || 0;
      return {
        id: typeof r.id === "string" && r.id ? r.id : newManualLineId(),
        description: String(r.description ?? "").trim(),
        hsn_code: String(r.hsn_code ?? "").trim(),
        qty,
        rate,
        gst_per: Number(r.gst_per) || 0,
        line_total: r.line_total != null ? toPaise(Number(r.line_total)) : manualLineTotal(qty, rate),
      };
    });
}

/** A line is kept only once it has a name and a value; blank rows are left out on save. */
export function isFilledManualLine(line: PurchaseReturnManualLine): boolean {
  return line.description.trim() !== "" || Math.abs(line.line_total) > 0.004;
}

/** What is wrong with a filled line, or null. */
export function manualLineProblem(line: PurchaseReturnManualLine, index: number): string | null {
  const n = `Manual line ${index + 1}`;
  if (!line.description.trim()) return `${n}: type the name (e.g. Scheme, Discount, CM).`;
  if (!(line.qty > 0)) return `${n} (${line.description}): qty must be more than 0.`;
  if (!(line.rate > 0)) return `${n} (${line.description}): type the rate.`;
  if (line.gst_per < 0 || line.gst_per > 100) return `${n} (${line.description}): GST % must be 0 to 100.`;
  return null;
}

/** The jsonb saved on the return (no blank rows; GST 0 for a DC return). */
export function manualLinesForSave(lines: PurchaseReturnManualLine[], isDC: boolean) {
  return lines.filter(isFilledManualLine).map((l) => ({
    id: l.id,
    description: l.description.trim(),
    hsn_code: l.hsn_code.trim() || null,
    qty: Number(l.qty) || 0,
    rate: Number(l.rate) || 0,
    gst_per: isDC ? 0 : Number(l.gst_per) || 0,
    line_total: manualLineTotal(l.qty, l.rate),
  }));
}

/** Rows for the debit note print, after the product rows. */
export function manualLinesAsPrintItems(lines: PurchaseReturnManualLine[]) {
  return lines.filter(isFilledManualLine).map((l) => ({
    id: l.id,
    product_name: l.description,
    brand: "",
    style: "",
    color: "",
    size: "",
    barcode: "",
    hsn_code: l.hsn_code,
    qty: l.qty,
    pur_price: l.rate,
    gst_per: l.gst_per,
    line_total: manualLineTotal(l.qty, l.rate),
    discount_percent: 0,
    discount_amount: 0,
    is_manual: true,
  }));
}

/** True when the database has no purchase_returns.manual_lines yet (SQL207 not run). */
export function isMissingManualLinesColumnError(err: unknown): boolean {
  const e = err as { message?: string } | null;
  const msg = String(e?.message ?? err ?? "").toLowerCase();
  return msg.includes("manual_lines") && (msg.includes("column") || msg.includes("schema cache") || msg.includes("does not exist"));
}

export const MANUAL_LINES_SQL_MISSING_MESSAGE =
  "Manual lines need SQL207 to be run once in Supabase (adds purchase_returns.manual_lines). Remove the manual lines to save without it.";
