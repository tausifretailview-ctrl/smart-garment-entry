/**
 * Sale Return lines like the Sale Bill (KS Footwear, Dec 2026): MRP, Price (before discount),
 * Disc % and Total. unit_price stays the price after discount, so the credit note, GST and every
 * report read the same amounts as before.
 */

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Disc % kept between 0 and 100 (blank / bad input = 0). */
export function clampSaleReturnDiscount(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(100, round2(n));
}

/** Price after the line discount, to the paisa. */
export function saleReturnPriceAfterDiscount(priceBeforeDiscount: number, discountPercent: number): number {
  const base = Math.max(0, Number(priceBeforeDiscount) || 0);
  return round2(base * (1 - clampSaleReturnDiscount(discountPercent) / 100));
}

export type SaleReturnPricedFromSale = {
  /** What the customer paid per piece (after line discount and the bill's flat discount share). */
  price: number;
  /** The bill line's rate before its discount. */
  originalPrice?: number;
  discountPercent?: number;
  mrp?: number;
};

export type SaleReturnLinePricing = {
  unitPrice: number;
  basePrice: number;
  discountPercent: number;
  mrp?: number;
};

/**
 * Price of a new return line.
 * - Found on a bill (the linked bill, else this customer's last bill of the barcode): what was
 *   paid, with that bill line's rate and Disc %.
 *   "Return at the price before discount" ticked: that price and no discount.
 * - Not found on a bill: the sale price less the customer's brand-wise discount, as the Sale
 *   Bill gives it.
 */
export function saleReturnLinePricing(args: {
  fromSale: SaleReturnPricedFromSale | null | undefined;
  salePrice: number;
  brandDiscountPercent: number;
  useOriginalPrice: boolean;
  mrp?: number | null;
}): SaleReturnLinePricing {
  const mrp = Number(args.fromSale?.mrp) > 0 ? Number(args.fromSale!.mrp) : Number(args.mrp) > 0 ? Number(args.mrp) : undefined;
  const s = args.fromSale;
  if (s && s.price > 0) {
    if (args.useOriginalPrice) return { unitPrice: s.price, basePrice: s.price, discountPercent: 0, mrp };
    const base = Number(s.originalPrice) > 0 ? Number(s.originalPrice) : s.price;
    return { unitPrice: s.price, basePrice: base, discountPercent: clampSaleReturnDiscount(s.discountPercent), mrp };
  }
  const base = Math.max(0, Number(args.salePrice) || 0);
  const disc = clampSaleReturnDiscount(args.brandDiscountPercent);
  return { unitPrice: saleReturnPriceAfterDiscount(base, disc), basePrice: base, discountPercent: disc, mrp };
}

/** The new sale_return_items columns (SQL 170). */
export const SALE_RETURN_LINE_EXTRA_COLUMNS = ["mrp", "price_before_discount", "discount_percent"] as const;

/** A save error caused by SQL 170 not being run yet (unknown column). */
export function isMissingSaleReturnExtraColumn(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  const msg = String(e.message || "");
  return (
    (e.code === "PGRST204" || e.code === "42703" || /column/i.test(msg)) &&
    SALE_RETURN_LINE_EXTRA_COLUMNS.some((c) => msg.includes(c))
  );
}

/** Rows without the SQL 170 columns, for a shop where it has not been run yet. */
export function withoutSaleReturnExtraColumns<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.map((r) => {
    const copy: Record<string, unknown> = { ...r };
    for (const c of SALE_RETURN_LINE_EXTRA_COLUMNS) delete copy[c];
    return copy as T;
  });
}
