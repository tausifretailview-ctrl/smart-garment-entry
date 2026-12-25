import {
  PREPRINTED_LETTERHEAD_TEMPLATES,
  isPosSaleDocument,
  resolvePosInvoiceTemplate,
  resolvePrintLogoOnPreprintedLetterhead,
  resolveSaleInvoiceTemplate,
} from "@/utils/invoicePrintFormat";

const CN_EPSILON = 0.5;

export interface SaleReturnPrintRedeemedBill {
  saleNumber: string;
  amount: number;
}

export type SaleReturnCreditPrintState =
  | "pending"
  | "partially_adjusted"
  | "adjusted"
  | "refunded";

export interface SaleReturnCreditPrintInfo {
  state: SaleReturnCreditPrintState;
  /** Uppercase heading shown on the print (e.g. "PENDING"). */
  label: string;
  creditAmount: number;
  adjustedAmount: number;
  balanceAmount: number;
  redeemedBills: SaleReturnPrintRedeemedBill[];
}

export interface SaleReturnCreditPrintInput {
  net_amount: number;
  refund_type?: string | null;
  credit_status?: string | null;
  /** Live spendable CN amount (same value the dashboard uses for Refund / Adjust). */
  availableAmount: number;
  actual_adjusted_amt?: number | null;
  redeemedBills?: SaleReturnPrintRedeemedBill[];
}

/**
 * CN status block for the sale-return print: pending (unused), partially adjusted or adjusted.
 * Cash-refund vouchers are not credit notes, so they get no block.
 */
export function buildSaleReturnCreditPrintInfo(
  input: SaleReturnCreditPrintInput,
): SaleReturnCreditPrintInfo | null {
  if (input.refund_type === "cash_refund") return null;

  const net = Math.max(0, Number(input.net_amount) || 0);
  const redeemedBills = (input.redeemedBills ?? []).filter((b) => b.saleNumber);

  if (input.credit_status === "refunded") {
    return {
      state: "refunded",
      label: "REFUNDED TO CUSTOMER",
      creditAmount: net,
      adjustedAmount: 0,
      balanceAmount: 0,
      redeemedBills,
    };
  }

  if (input.credit_status === "adjusted_outstanding") {
    return {
      state: "adjusted",
      label: "ADJUSTED",
      creditAmount: net,
      adjustedAmount: net,
      balanceAmount: 0,
      redeemedBills,
    };
  }

  const available = Math.min(net, Math.max(0, Number(input.availableAmount) || 0));
  const reportedAdjusted = Math.max(0, Number(input.actual_adjusted_amt) || 0);
  const adjusted = Math.min(net, Math.max(reportedAdjusted, net - available));

  let state: SaleReturnCreditPrintState;
  if (adjusted <= CN_EPSILON) state = "pending";
  else if (net - adjusted <= CN_EPSILON || available <= CN_EPSILON) state = "adjusted";
  else state = "partially_adjusted";

  const label =
    state === "pending" ? "PENDING" : state === "adjusted" ? "ADJUSTED" : "PARTIALLY ADJUSTED";

  return {
    state,
    label,
    creditAmount: net,
    adjustedAmount: state === "pending" ? 0 : adjusted,
    balanceAmount: state === "adjusted" ? 0 : available,
    redeemedBills,
  };
}

/**
 * Shop logo on the return print. Preprinted-letterhead templates already carry the
 * letterhead, so the logo stays off unless the org opted in (same rule as invoices).
 */
export function shouldShowSaleReturnLogo(opts: {
  logoUrl?: string | null;
  originalSaleNumber?: string | null;
  saleSettings?: {
    invoice_template?: string | null;
    pos_invoice_template?: string | null;
    print_logo_on_preprinted_letterhead?: boolean | null;
  } | null;
}): boolean {
  if (!String(opts.logoUrl || "").trim()) return false;
  const fromPos =
    !opts.originalSaleNumber || isPosSaleDocument({ sale_number: opts.originalSaleNumber });
  const template = fromPos
    ? resolvePosInvoiceTemplate(opts.saleSettings)
    : resolveSaleInvoiceTemplate(opts.saleSettings);
  if (PREPRINTED_LETTERHEAD_TEMPLATES.has(template)) {
    return resolvePrintLogoOnPreprintedLetterhead(opts.saleSettings);
  }
  return true;
}

/**
 * Taxable (pre-GST) value of a sale return for prints.
 * Inclusive returns save net_amount = gross_amount (GST inside the rate);
 * exclusive returns save net_amount = gross_amount + gst_amount.
 */
export function saleReturnIsInclusive(ret: { gross_amount: number; gst_amount: number; net_amount: number }): boolean {
  const gst = Number(ret.gst_amount || 0);
  if (gst <= 0.005) return false;
  return Math.abs(Number(ret.net_amount || 0) - Number(ret.gross_amount || 0)) < 0.01;
}

export function saleReturnTaxableAmount(ret: { gross_amount: number; gst_amount: number; net_amount: number }): number {
  const gross = Number(ret.gross_amount || 0);
  return saleReturnIsInclusive(ret) ? gross - Number(ret.gst_amount || 0) : gross;
}

export function saleReturnLineTaxable(lineTotal: number, gstPercent: number, inclusive: boolean): number {
  const total = Number(lineTotal || 0);
  const gst = Number(gstPercent || 0);
  return inclusive && gst > 0 ? (total * 100) / (100 + gst) : total;
}

/* ------------------------------------------------------------------ */
/* Sale Return printed in the shop's Sale Invoice format               */
/* ------------------------------------------------------------------ */

/** Title printed on a Sale Return that uses the invoice format. */
export const SALE_RETURN_INVOICE_TITLE = "CREDIT NOTE (SALE RETURN)";

/**
 * Settings → Sale switch: print Sale Returns in the Sale Invoice format the shop picked
 * (same template, GST summary, bank details) instead of the plain credit-note layout.
 * Thermal paper keeps the receipt-style credit note.
 */
export function saleReturnUsesInvoiceFormat(
  saleSettings: { sale_return_invoice_format?: boolean | null } | null | undefined,
  paperFormat: string,
): boolean {
  return saleSettings?.sale_return_invoice_format === true && paperFormat !== "thermal";
}

export interface SaleReturnInvoicePrintLine {
  product_name: string;
  product_id?: string | null;
  size?: string | null;
  color?: string | null;
  barcode?: string | null;
  hsn_code?: string | null;
  mrp?: number | null;
  quantity: number;
  unit_price: number;
  gst_percent: number;
  discount_percent?: number | null;
  line_total: number;
}

export interface SaleReturnInvoicePrintInput {
  gross_amount: number;
  gst_amount: number;
  net_amount: number;
  original_sale_number?: string | null;
  credit_note_number?: string | null;
  return_number?: string | null;
  notes?: string | null;
  refund_type?: string | null;
  credit_info?: SaleReturnCreditPrintInfo | null;
  items?: SaleReturnInvoicePrintLine[];
}

function inr2(n: number): string {
  return `₹${(Math.round(n * 100) / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/**
 * Amounts and lines for InvoiceWrapper. Line totals are passed as saved: inclusive returns
 * hold GST inside the line, exclusive returns hold the taxable value and GST is added below,
 * so the invoice format prints the same CGST/SGST (or IGST) split as a Sale Bill.
 */
export function buildSaleReturnInvoicePrint(ret: SaleReturnInvoicePrintInput) {
  const inclusive = saleReturnIsInclusive(ret);
  const gross = Number(ret.gross_amount || 0);
  const gst = Number(ret.gst_amount || 0);
  const net = Number(ret.net_amount || 0);
  const expected = inclusive ? gross : gross + gst;
  const diff = Math.round((net - expected) * 100) / 100;
  // Small difference = round off; a bigger shortfall is a discount taken on the return.
  const roundOff = Math.abs(diff) < 1 ? diff : 0;
  const discount = diff <= -1 ? -diff : 0;

  const items = (ret.items ?? []).map((item, index) => ({
    sr: index + 1,
    particulars: item.product_name,
    productId: item.product_id || undefined,
    size: item.size || "",
    barcode: item.barcode || "",
    hsn: item.hsn_code || "",
    sp: Number(item.mrp || item.unit_price || 0),
    mrp: item.mrp != null ? Number(item.mrp) : undefined,
    qty: Number(item.quantity || 0),
    rate: Number(item.unit_price || 0),
    total: Number(item.line_total || 0),
    color: item.color || "",
    gstPercent: Number(item.gst_percent || 0),
    discountPercent: Number(item.discount_percent || 0),
  }));

  const noteParts: string[] = [];
  // The return number prints as the bill number; the CN number and original bill go in the note.
  if (ret.credit_note_number) noteParts.push(`Credit Note No: ${ret.credit_note_number}`);
  if (ret.original_sale_number) noteParts.push(`Against Invoice: ${ret.original_sale_number}`);
  const info = ret.refund_type === "cash_refund" ? null : ret.credit_info ?? null;
  if (info) {
    let status = `CN Status: ${info.label}`;
    if (info.state === "adjusted" || info.state === "partially_adjusted") {
      status += ` ${inr2(info.adjustedAmount)}`;
      const bills = info.redeemedBills.map((b) => b.saleNumber).filter(Boolean);
      if (bills.length) status += ` on ${bills.join(", ")}`;
      if (info.state === "partially_adjusted") status += `, Balance ${inr2(info.balanceAmount)}`;
    }
    noteParts.push(status);
  } else if (ret.refund_type === "cash_refund") {
    noteParts.push("Refunded to customer");
  }
  // Printed by InvoiceWrapper on every template (some invoice formats have no Note box).
  const reference = noteParts.join(" | ");
  const notes = String(ret.notes || "").trim();

  return {
    items,
    subTotal: gross,
    discount,
    roundOff,
    grandTotal: net,
    taxType: (inclusive ? "inclusive" : "exclusive") as "inclusive" | "exclusive",
    notes,
    reference,
  };
}

/** Return date for the invoice header: the save time when saved that day, else noon of the return date. */
export function saleReturnPrintDate(returnDate: string, createdAt?: string | null): Date {
  const day = String(returnDate || "").slice(0, 10);
  if (createdAt) {
    const saved = new Date(createdAt);
    const savedDay = `${saved.getFullYear()}-${String(saved.getMonth() + 1).padStart(2, "0")}-${String(saved.getDate()).padStart(2, "0")}`;
    if (!Number.isNaN(saved.getTime()) && savedDay === day) return saved;
  }
  return new Date(`${day}T12:00:00`);
}
