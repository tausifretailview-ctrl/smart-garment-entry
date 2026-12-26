/**
 * Purchase Order money maths (Dec 2026 redesign: line Disc %, bill discount, charges and round
 * off, like the Purchase Bill). Shared by the entry page and its print so both show the same
 * numbers.
 */

export type PurchaseOrderTaxType = "exclusive" | "inclusive";

export type PurchaseOrderLineMoney = {
  qty: number;
  rate: number;
  discountPercent?: number;
  gstPercent: number;
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/** qty × rate less the line Disc %. */
export function purchaseOrderLineSubTotal(line: PurchaseOrderLineMoney): number {
  const gross = num(line.qty) * num(line.rate);
  const disc = Math.min(100, Math.max(0, num(line.discountPercent)));
  return gross * (1 - disc / 100);
}

/** Line amount: with GST added (exclusive rates) or the rate already holds GST (inclusive). */
export function purchaseOrderLineTotal(line: PurchaseOrderLineMoney, taxType: PurchaseOrderTaxType): number {
  const sub = purchaseOrderLineSubTotal(line);
  return r2(taxType === "exclusive" ? sub * (1 + num(line.gstPercent) / 100) : sub);
}

export type PurchaseOrderTotals = {
  totalQty: number;
  /** Σ qty × rate, before any discount. */
  grossAmount: number;
  /** Line discounts. */
  itemDiscount: number;
  /** Line discounts + bill discount (stored as purchase_orders.discount_amount). */
  discountAmount: number;
  /** Value before GST after all discounts. */
  taxableAmount: number;
  gstAmount: number;
  otherCharges: number;
  roundOff: number;
  netAmount: number;
};

/**
 * Bill discount is spread over the lines in proportion to their value before GST is worked out,
 * the same way the Purchase Bill does it. Net is rounded to the nearest rupee.
 */
export function purchaseOrderTotals(
  lines: PurchaseOrderLineMoney[],
  taxType: PurchaseOrderTaxType,
  billDiscount = 0,
  otherCharges = 0,
): PurchaseOrderTotals {
  let totalQty = 0;
  let gross = 0;
  let sub = 0;
  let gstFull = 0; // GST before the bill discount
  let valueFull = 0; // value before GST before the bill discount
  for (const l of lines) {
    const q = num(l.qty);
    const s = purchaseOrderLineSubTotal(l);
    const g = num(l.gstPercent);
    totalQty += q;
    gross += q * num(l.rate);
    sub += s;
    if (taxType === "exclusive") {
      valueFull += s;
      gstFull += (s * g) / 100;
    } else {
      const base = s / (1 + g / 100);
      valueFull += base;
      gstFull += s - base;
    }
  }
  const billDisc = Math.min(Math.max(0, num(billDiscount)), sub);
  const ratio = sub > 0 ? (sub - billDisc) / sub : 0;
  const taxable = valueFull * ratio;
  const gst = gstFull * ratio;
  const charges = num(otherCharges);
  const raw = taxable + gst + charges;
  const net = Math.round(raw);
  return {
    totalQty,
    grossAmount: r2(gross),
    itemDiscount: r2(gross - sub),
    discountAmount: r2(gross - sub + billDisc),
    taxableAmount: r2(taxable),
    gstAmount: r2(gst),
    otherCharges: r2(charges),
    roundOff: r2(net - raw),
    netAmount: net,
  };
}
