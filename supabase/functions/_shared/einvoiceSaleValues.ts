/**
 * Review B5 (Dec 2026): the values a regular B2B e-invoice (generate-einvoice) sends for a bill.
 *
 * The function took every line_total as a GST-inclusive price and never took the bill discount
 * off before tax, so a bill with a bill discount sent more GST than the bill shows (bill GST
 * Rs 1,620, e-invoice Rs 1,800); freight (other_charges) was sent as 0, and the IRP sum check
 * did not hold.
 *
 * Now each line is worked out as GSTR-1 / GSTR-3B do (src/utils/gstOutwardTotals.ts — the same
 * three rules are copied here, Deno cannot import from src; a test keeps them equal):
 *  - its share of the bill discount (discount_share, a before-tax amount on an exclusive bill)
 *    is taken off first;
 *  - an exclusive Sale Bill line_total already has GST in it, a POS exclusive line does not.
 * Freight goes in OthChrg (not taxed, as on the bill); points redeemed are the invoice-level
 * Discount (taken off after tax, as on the bill); the paisa left over is the round-off, so
 * AssVal + GST + OthChrg - Discount + RndOffAmt = TotInvVal always holds.
 */

export type EInvoiceTaxType = "inclusive" | "exclusive" | "no_gst";

/** Same as normalizeGstTaxType (src/utils/gstRegisterUtils.ts). */
export function normalizeEInvoiceTaxType(value?: string | null): EInvoiceTaxType {
  const v = String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (v === "exclusive" || v === "gst_exclusive") return "exclusive";
  if (v === "no_gst" || v === "without_gst" || v === "bill_of_supply") return "no_gst";
  return "inclusive";
}

/** The bill's tax type, else the shop's POS / sale default (as resolveReportTaxType). */
export function einvoiceBillTaxType(
  saleTaxType: string | null | undefined,
  saleType: string | null | undefined,
  saleSettings?: { default_tax_type?: string | null; default_pos_tax_type?: string | null } | null,
): EInvoiceTaxType {
  const raw = String(saleTaxType ?? "").trim();
  if (raw) return normalizeEInvoiceTaxType(raw);
  if (String(saleType || "").toLowerCase() === "pos") {
    const pos = saleSettings?.default_pos_tax_type;
    if (pos != null && String(pos).trim() !== "") return normalizeEInvoiceTaxType(pos);
  }
  return normalizeEInvoiceTaxType(saleSettings?.default_tax_type);
}

/** Same as exclusiveLineTotalHasTax (gstOutwardTotals.ts). */
export function exclusiveLineTotalHasTax(taxType: EInvoiceTaxType, saleType: string | null | undefined): boolean {
  return taxType === "exclusive" && String(saleType || "").toLowerCase() !== "pos";
}

/** Same as billLineValue (gstOutwardTotals.ts). */
export function billLineValue(
  line: { line_total?: number | null; discount_share?: number | null; gst_percent?: number | null },
  taxType: EInvoiceTaxType,
  saleType: string | null | undefined,
): number {
  const total = Number(line.line_total) || 0;
  const share = Number(line.discount_share) || 0;
  if (exclusiveLineTotalHasTax(taxType, saleType)) {
    return total / (1 + (Number(line.gst_percent) || 0) / 100) - share;
  }
  return total - share;
}

/** Same as lineTaxableAndGst (gstOutwardTotals.ts). */
export function lineTaxableAndGst(lineTotal: number, rate: number, taxType: EInvoiceTaxType): { taxable: number; gst: number } {
  const total = lineTotal || 0;
  const gstPercent = rate || 0;
  if (taxType === "no_gst" || gstPercent <= 0) return { taxable: total, gst: 0 };
  if (taxType === "exclusive") return { taxable: total, gst: total * (gstPercent / 100) };
  const taxable = total / (1 + gstPercent / 100);
  return { taxable, gst: total - taxable };
}

const r2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

export type EInvoiceSaleLineIn = {
  quantity?: number | null;
  unit_price?: number | null;
  line_total?: number | null;
  discount_share?: number | null;
  gst_percent?: number | null;
  deleted_at?: string | null;
};

export type EInvoiceLineValues = {
  qty: number;
  unitPrice: number;
  /** Qty x unit price (raised to the taxable value when the line sold above its price). */
  totAmt: number;
  /** TotAmt - AssAmt: line discount, bill discount share and (inclusive bills) the GST inside. */
  discount: number;
  assAmt: number;
  gstRate: number;
  gst: number;
  totItemVal: number;
};

export type EInvoiceSaleValues<L> = {
  lines: Array<{ line: L; values: EInvoiceLineValues }>;
  assVal: number;
  gstTotal: number;
  othChrg: number;
  /** Invoice-level discount after tax: points redeemed. */
  discount: number;
  rndOffAmt: number;
  totInvVal: number;
};

/** A bill's e-invoice values; deleted lines are left out. */
export function einvoiceSaleValues<L extends EInvoiceSaleLineIn>(
  sale: {
    sale_type?: string | null;
    net_amount?: number | null;
    other_charges?: number | null;
    points_redeemed_amount?: number | null;
    sale_return_adjust?: number | null;
  },
  items: readonly L[],
  taxType: EInvoiceTaxType,
  opts: { intraState?: boolean } = {},
): EInvoiceSaleValues<L> {
  const lines = items
    .filter((it) => !it.deleted_at)
    .map((line) => {
      const qty = Number(line.quantity) || 0;
      const rate = Number(line.gst_percent) || 0;
      const { taxable, gst } = lineTaxableAndGst(billLineValue(line, taxType, sale.sale_type), rate, taxType);
      const assAmt = r2(taxable);
      // Inside the state the IRP wants CGST = SGST exactly, so an odd-paisa GST (Rs 12.35) is
      // sent as two equal halves (6.18 + 6.18); the paisa difference goes to the round-off.
      const gstAmt = opts.intraState ? evenGst(gst) : r2(gst);
      let unitPrice = r2(Number(line.unit_price) || 0);
      let totAmt = r2(qty * unitPrice);
      if (totAmt < assAmt) {
        totAmt = assAmt;
        unitPrice = qty > 0 ? r2(assAmt / qty) : assAmt;
      }
      return {
        line,
        values: {
          qty,
          unitPrice,
          totAmt,
          discount: r2(totAmt - assAmt),
          assAmt,
          gstRate: rate,
          gst: gstAmt,
          totItemVal: r2(assAmt + gstAmt),
        },
      };
    });
  const assVal = r2(lines.reduce((s, l) => s + l.values.assAmt, 0));
  const gstTotal = r2(lines.reduce((s, l) => s + l.values.gst, 0));
  const othChrg = r2(Math.max(0, Number(sale.other_charges) || 0));
  const discount = r2(Math.max(0, Number(sale.points_redeemed_amount) || 0));
  // The invoice's value: a sale return adjusted on the bill is a settlement, not a lower price.
  const totInvVal = r2((Number(sale.net_amount) || 0) + Math.max(0, Number(sale.sale_return_adjust) || 0));
  const rndOffAmt = r2(totInvVal - (assVal + gstTotal + othChrg - discount));
  return { lines, assVal, gstTotal, othChrg, discount, rndOffAmt, totInvVal };
}

/**
 * Equal CGST / SGST halves of a GST amount. The IRP rejects a line whose CGST and SGST differ
 * ("For Sl. No 1, SGST and CGST amounts are not equal"), so an odd paisa is never given to one
 * side: each half is rounded to the paisa (Rs 12.35 -> 6.18 + 6.18). Pass a GST already made
 * even (einvoiceSaleValues with intraState) and the halves add back up to it exactly.
 */
export function splitCgstSgst(gst: number): { cgst: number; sgst: number } {
  const half = halfPaise(gst) / 100;
  return { cgst: half, sgst: half };
}

function halfPaise(gst: number): number {
  const paise = Math.round((Number(gst) || 0) * 100);
  return Math.sign(paise) * Math.round(Math.abs(paise) / 2);
}

/** A GST amount that splits into two equal paisa halves (twice the rounded half). */
export function evenGst(gst: number): number {
  return (halfPaise(gst) * 2) / 100;
}
