export type PurchaseReturnTaxType = "exclusive" | "inclusive" | "dc";

export interface PurchaseReturnLineInput {
  qty: number;
  pur_price: number;
  line_total: number;
  gst_per: number;
  product_id: string;
  sku_id: string;
  size: string;
  color?: string | null;
  hsn_code?: string | null;
  barcode?: string | null;
}

export interface PurchaseReturnTotals {
  grossAmount: number;
  gstAmount: number;
  netAmount: number;
}

/** Rupees to the paisa (purchase bills use the same rounding). */
const toPaise = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Debit note footer. GST Exclusive follows the purchase bill exactly (computePurchaseBillGst):
 * the bill discount is shared over the lines by their value, and each line's taxable value and
 * GST are rounded to the paisa before they are added (Dec 2026: the return showed a net of
 * ₹1,084.997 and GST a few paise off the supplier's bill). Every figure is to the paisa.
 */
export function calculatePurchaseReturnTotals(
  lineItems: Array<Pick<PurchaseReturnLineInput, "line_total" | "gst_per">>,
  taxType: PurchaseReturnTaxType,
  discountAmount: number
): PurchaseReturnTotals {
  const lineTotal = lineItems.reduce((sum, r) => sum + toPaise(r.line_total), 0);
  const discount = toPaise(discountAmount);

  if (taxType === "exclusive") {
    const gross = toPaise(lineTotal);
    if (gross <= 0) return { grossAmount: gross, gstAmount: 0, netAmount: toPaise(gross - discount) };
    let taxable = 0;
    let gst = 0;
    for (const r of lineItems) {
      const line = toPaise(r.line_total);
      const share = toPaise((line / gross) * discount);
      const lineTaxable = toPaise(line - share);
      taxable += lineTaxable;
      gst += toPaise((lineTaxable * (Number(r.gst_per) || 0)) / 100);
    }
    return { grossAmount: gross, gstAmount: toPaise(gst), netAmount: toPaise(taxable + gst) };
  }

  if (taxType === "inclusive") {
    // Rates include GST: take the bill discount off each line first, then split out the GST.
    let totalGross = 0;
    let totalGst = 0;
    let net = 0;
    for (const item of lineItems) {
      const line = toPaise(item.line_total);
      const share = lineTotal > 0 ? toPaise((line / lineTotal) * discount) : 0;
      const afterDiscount = toPaise(line - share);
      const rate = (Number(item.gst_per) || 0) / 100;
      const base = toPaise(line / (1 + rate));
      const gstAmt = toPaise(afterDiscount - afterDiscount / (1 + rate));
      totalGross += base;
      totalGst += gstAmt;
      net += afterDiscount;
    }
    return { grossAmount: toPaise(totalGross), gstAmount: toPaise(totalGst), netAmount: toPaise(net) };
  }

  const gross = toPaise(lineTotal);
  return { grossAmount: gross, gstAmount: 0, netAmount: toPaise(gross - discount) };
}

/**
 * GST type of a saved return. Returns do not store it, and reopening every return as GST
 * Exclusive put GST on top of a GST Inclusive return a second time. Exclusive keeps
 * gross = the lines' total; inclusive keeps gross = the lines without their GST.
 */
export function inferPurchaseReturnTaxType(saved: {
  isDc: boolean;
  grossAmount: number;
  gstAmount: number;
  lineTotal: number;
}): PurchaseReturnTaxType {
  if (saved.isDc) return "dc";
  const gross = Number(saved.grossAmount) || 0;
  const gst = Number(saved.gstAmount) || 0;
  const lines = Number(saved.lineTotal) || 0;
  // Inclusive: the saved gross is the lines with their GST taken out, so clearly below them.
  if (gst > 0.005 && lines > 0 && gross < lines - 0.5) return "inclusive";
  return "exclusive";
}

export function buildPurchaseReturnItemPayload(item: PurchaseReturnLineInput, isDC: boolean) {
  return {
    product_id: item.product_id,
    sku_id: item.sku_id,
    size: item.size,
    color: item.color || null,
    qty: item.qty,
    pur_price: item.pur_price,
    gst_per: isDC ? 0 : item.gst_per,
    is_dc: isDC,
    hsn_code: item.hsn_code || null,
    barcode: item.barcode || null,
    line_total: item.line_total,
  };
}


/**
 * Line discount is not stored on purchase_return_items; line_total is saved after
 * discount, so the discount is the gap between qty × rate and line_total.
 */
export function derivePurchaseReturnLineDiscount(item: {
  qty: number;
  pur_price: number;
  line_total: number;
}): { discount_amount: number; discount_percent: number } {
  const base = (Number(item.qty) || 0) * (Number(item.pur_price) || 0);
  const gap = Math.round((base - (Number(item.line_total) || 0)) * 100) / 100;
  if (base <= 0 || gap <= 0.005) return { discount_amount: 0, discount_percent: 0 };
  return {
    discount_amount: gap,
    discount_percent: Math.round((gap / base) * 10000) / 100,
  };
}

/**
 * Round off for the debit note: the amount that takes the net to the nearest rupee
 * (Dec 2026: Tausif asked for round off on Purchase Return, e.g. ₹88,152.75 → +0.25 → ₹88,153).
 */
export function purchaseReturnAutoRoundOff(netBeforeRoundOff: number): number {
  const net = toPaise(netBeforeRoundOff);
  return toPaise(Math.round(net) - net);
}

/** True when the database has no purchase_returns.round_off yet (SQL not run). */
export function isMissingRoundOffColumnError(err: unknown): boolean {
  const e = err as { message?: string } | null;
  const msg = String(e?.message ?? err ?? "").toLowerCase();
  return msg.includes("round_off") && (msg.includes("column") || msg.includes("schema cache"));
}

/**
 * Runs a purchase_returns write; when the round_off column is missing, runs it again without
 * round_off so a return still saves before the SQL is run (net_amount already has it).
 */
export async function withoutRoundOffIfMissing<P extends Record<string, unknown>, R extends { error: unknown }>(
  payload: P,
  run: (p: Record<string, unknown>) => PromiseLike<R>,
): Promise<R> {
  const retry = () => {
    const { round_off: _drop, ...rest } = payload;
    return run(rest);
  };
  try {
    const res = await run(payload);
    if (res.error && "round_off" in payload && isMissingRoundOffColumnError(res.error)) return await retry();
    return res;
  } catch (err) {
    if (!("round_off" in payload) || !isMissingRoundOffColumnError(err)) throw err;
    return await retry();
  }
}
