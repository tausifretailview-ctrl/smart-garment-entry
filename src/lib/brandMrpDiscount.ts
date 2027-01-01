/**
 * Brand discount on MRP for all customers (wholesale distributors, Tally style).
 *
 * The shop gives every customer the same brand % off MRP (DHL 31.75%, Welcome 30% …) and the
 * GST is added at the bottom of the bill. The discount lives in each size's sale price:
 *
 *   without GST (GST-exclusive bills):  MRP × (1 − brand %) ÷ 1.05   e.g. 1499 @ 35% → 927.95
 *   with GST    (GST-inclusive bills):  MRP × (1 − brand %)          e.g. 1499 @ 35% → 974.35
 *
 * With the garment/footwear GST slab rule on, a pair whose discounted MRP is above the slab
 * threshold (₹2,625 = ₹2,500 + 5%) is priced ÷ 1.18. Between ₹2,625 and about ₹2,950 no GST
 * rate gives the same total (÷ 1.18 lands under ₹2,500, so the bill charges 5%): those sizes
 * are a "grey band" and are left for the shop to price by hand.
 *
 * The list is kept in settings.sale_settings.brand_mrp_discounts.
 */

export type BrandMrpDiscount = { brand: string; percent: number };
export type BrandMrpPriceBasis = "exclusive" | "inclusive";

export type BrandMrpSlab = {
  enabled: boolean;
  /** Discounted MRP (with GST) above which the pair is 18%. Default 2625. */
  threshold: number;
  /** GST at or below the threshold. Default 5. */
  belowRate: number;
  /** GST above the threshold. Default 18. */
  aboveRate?: number;
};

export type BrandMrpPriceResult =
  | { kind: "price"; price: number; gstPercent: number }
  | { kind: "grey"; gstPercent: number }
  | { kind: "none" };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Brand names compared without case or extra spaces. */
export function brandMrpKey(brand: string | null | undefined): string {
  return String(brand ?? "").trim().replace(/\s+/g, " ").toUpperCase();
}

/** 0 … 99.99 with two decimals; anything else is 0. */
export function clampBrandMrpPercent(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return round2(Math.min(99.99, n));
}

/** The saved list, cleaned: one row per brand, percent above 0. */
export function readBrandMrpDiscounts(saleSettings: unknown): BrandMrpDiscount[] {
  const raw = (saleSettings as { brand_mrp_discounts?: unknown } | null | undefined)?.brand_mrp_discounts;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BrandMrpDiscount[] = [];
  for (const row of raw) {
    const brand = String((row as { brand?: unknown })?.brand ?? "").trim();
    const percent = clampBrandMrpPercent((row as { percent?: unknown })?.percent);
    const key = brandMrpKey(brand);
    if (!key || percent <= 0 || seen.has(key)) continue;
    seen.add(key);
    out.push({ brand, percent });
  }
  return out;
}

/** Saved basis, else the shop's default bill tax type. */
export function readBrandMrpPriceBasis(saleSettings: unknown): BrandMrpPriceBasis {
  const s = (saleSettings ?? {}) as { brand_mrp_price_basis?: unknown; default_tax_type?: unknown };
  if (s.brand_mrp_price_basis === "inclusive" || s.brand_mrp_price_basis === "exclusive") {
    return s.brand_mrp_price_basis;
  }
  return s.default_tax_type === "inclusive" ? "inclusive" : "exclusive";
}

/** The sale price one size should have for its brand %. */
export function brandMrpSalePrice(args: {
  mrp: number;
  percent: number;
  /** The product's own sale GST %, used when the slab rule is off. */
  productGst: number;
  basis: BrandMrpPriceBasis;
  slab: BrandMrpSlab;
}): BrandMrpPriceResult {
  const mrp = Number(args.mrp) || 0;
  const pct = clampBrandMrpPercent(args.percent);
  if (mrp <= 0 || pct <= 0) return { kind: "none" };
  const incl = (mrp * (100 - pct)) / 100;
  const below = Number.isFinite(args.slab.belowRate) ? args.slab.belowRate : 5;
  const above = args.slab.aboveRate ?? 18;
  const threshold = args.slab.threshold > 0 ? args.slab.threshold : 2625;

  let gst = Number(args.productGst) || 0;
  if (args.slab.enabled) gst = incl > threshold ? above : below;

  if (args.basis === "inclusive") return { kind: "price", price: round2(incl), gstPercent: gst };

  const ex = incl / (1 + gst / 100);
  // The Sale Bill judges the slab on the price without GST plus the lower rate.
  if (args.slab.enabled && gst === above && ex * (1 + below / 100) <= threshold) {
    return { kind: "grey", gstPercent: above };
  }
  return { kind: "price", price: round2(ex), gstPercent: gst };
}
