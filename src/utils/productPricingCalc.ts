/**
 * Product-entry pricing helpers for Purchase → Markup → (MRP) → Sale.
 *
 * When `purchase_settings.show_mrp === true`:
 *   MRP = round(purchase * (1 + markup%/100))
 *   Sale = round(MRP * (1 - saleDisc%/100))
 *
 * When show_mrp is false/null (caller passes showMrp=false):
 *   Sale = round(purchase * (1 + markup%/100))  — legacy direct path
 *
 * The sale-disc % used here is MRP pricing. Persist it on
 * products.pricing_sale_disc_percent so labels can read it. It must NOT be
 * written to product.sale_discount_type / sale_discount_value (those drive
 * live POS catalogue discount via product_entry_discount_enabled).
 */

export function calcMarkedUpPrice(purchasePrice: number, markupPercent: number): number {
  return Math.round(purchasePrice * (1 + markupPercent / 100));
}

export function calcSaleFromMrp(mrp: number, saleDiscPercent: number): number {
  const disc = Number.isFinite(saleDiscPercent) ? saleDiscPercent : 0;
  return Math.round(mrp * (1 - disc / 100));
}

export type PurchaseMarkupPricingResult = {
  /** Set only when showMrp is true (markup target is MRP). */
  mrp?: number;
  salePrice: number;
};

/**
 * Apply Purchase + Markup% → sale (and MRP when showMrp).
 * Caller must only pass showMrp=true when purchase_settings.show_mrp === true.
 */
export function applyPurchaseMarkupPricing(opts: {
  showMrp: boolean;
  purchasePrice: number;
  markupPercent: number;
  /** Ephemeral pricing disc %; ignored when showMrp is false. */
  saleDiscPercent?: number;
}): PurchaseMarkupPricingResult {
  const marked = calcMarkedUpPrice(opts.purchasePrice, opts.markupPercent);
  if (opts.showMrp) {
    return {
      mrp: marked,
      salePrice: calcSaleFromMrp(marked, opts.saleDiscPercent ?? 0),
    };
  }
  return { salePrice: marked };
}

/** Parse a percent string from an input; empty/invalid → NaN (caller decides). */
export function parsePricingPercent(raw: string): number {
  return parseFloat(raw);
}

/**
 * Persistable Sale Disc % from the MRP pricing field.
 * Blank, 0, or invalid → null (label must not print "DIS: 0%").
 */
export function normalizePricingSaleDiscPercent(
  raw: string | number | null | undefined,
): number | null {
  if (raw === "" || raw == null) return null;
  const n = typeof raw === "number" ? raw : parseFloat(String(raw).trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

export function pricingSaleDiscPercentInputValue(
  stored: number | null | undefined,
): string {
  const n = normalizePricingSaleDiscPercent(stored);
  return n == null ? "" : String(n);
}

/**
 * Sale Disc % worked back from MRP and Sale Price (MRP 1500, Sale 1300 → "13.33"), for the
 * Sale Disc % box when the Sale Price is typed. Blank when there is no MRP, no sale price, or the
 * sale price is not below MRP (no discount to show).
 */
export function saleDiscPercentFromMrp(
  mrp: number | null | undefined,
  salePrice: number | null | undefined,
): string {
  const m = Number(mrp);
  const s = Number(salePrice);
  if (!Number.isFinite(m) || !Number.isFinite(s) || m <= 0 || s <= 0 || s >= m) return "";
  return String(Math.round(((m - s) / m) * 10000) / 100);
}

/**
 * Variant Details row (Add Product, MRP on): the Sale Price after the row's MRP is changed, so
 * the row keeps its Sale Disc % (MRP 2250 / Sale 1304, MRP → 2300 keeps 42.04% → 1333).
 * - `typedDisc`: the Sale Disc % typed on that row (when it still matches the row), used first.
 * - A row with no Sale Price yet takes the form's Sale Disc % (`formDisc`).
 * - A row whose Sale Price was entered without an MRP, or is above the old MRP, keeps its price.
 * Returns null when the Sale Price should stay as it is.
 */
export function variantSaleForNewMrp(opts: {
  newMrp: number | null | undefined;
  oldMrp: number | null | undefined;
  salePrice: number | null | undefined;
  typedDisc?: string | null;
  formDisc?: string | null;
}): number | null {
  const mrp = Number(opts.newMrp);
  if (!Number.isFinite(mrp) || mrp <= 0) return null;
  const typed = opts.typedDisc != null && opts.typedDisc !== "" ? parseFloat(opts.typedDisc) : NaN;
  if (Number.isFinite(typed)) return calcSaleFromMrp(mrp, typed);
  const sale = Number(opts.salePrice);
  const old = Number(opts.oldMrp);
  if (!Number.isFinite(sale) || sale <= 0) {
    const formDisc = parseFloat(opts.formDisc ?? "");
    return calcSaleFromMrp(mrp, Number.isFinite(formDisc) ? formDisc : 0);
  }
  if (Number.isFinite(old) && old > 0 && sale <= old) {
    return calcSaleFromMrp(mrp, ((old - sale) / old) * 100);
  }
  return null;
}
