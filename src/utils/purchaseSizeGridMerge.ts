/**
 * Purchase size grid: one cell per colour + size. A size that is there more than once (a
 * repurchase at a new rate made a new size row with its own barcode) shows once, with the
 * newest row's rates, barcode and id, and the stock of all of them.
 */
import { compareSizes } from "@/utils/sizeSort";
import { variantFreshness } from "@/utils/purchaseProductSearchGroup";

export type GridSize = {
  id: string;
  size: string;
  color?: string;
  sale_price?: number;
  pur_price?: number;
  mrp?: number;
  barcode?: string;
  barcode_source?: string;
  stock_qty?: number;
  created_at?: string | null;
  last_purchase_date?: string | null;
  /** Size group name: size 2 of the kids 2-5 group and size 2 of the 1-13 group stay apart. */
  size_group?: string;
};

export function mergeRepeatedGridSizes<T extends GridSize>(variants: readonly T[]): T[] {
  const grouped = new Map<string, T>();

  variants.forEach((variant) => {
    const color = (variant.color || "").trim();
    const size = (variant.size || "").trim();
    const key = `${color.toUpperCase()}||${(variant.size_group || "").trim().toUpperCase()}||${size.toUpperCase()}`;
    const existing = grouped.get(key);

    if (!existing) {
      grouped.set(key, {
        ...variant,
        color,
        size,
        stock_qty: variant.stock_qty || 0,
      });
      return;
    }

    // Same size twice: a repurchase at a new rate made a new size row (own barcode). Use the
    // newest one whole (rates, barcode, id), not whichever the database returned first
    // (Dec 2026: the grid loaded Sale 520 when the latest rate was 580).
    const newer = variantFreshness(variant) > variantFreshness(existing) ? { ...variant, color, size } : existing;
    const older = newer === existing ? variant : existing;
    grouped.set(key, {
      ...newer,
      stock_qty: (existing.stock_qty || 0) + (variant.stock_qty || 0),
      pur_price: newer.pur_price || older.pur_price,
      sale_price: newer.sale_price || older.sale_price,
      mrp: newer.mrp || older.mrp,
      barcode: newer.barcode || older.barcode,
      barcode_source: newer.barcode_source || older.barcode_source,
      id: newer.id || older.id,
    });
  });

  return Array.from(grouped.values()).sort((a, b) => {
    const colorCompare = (a.color || "").localeCompare(b.color || "");
    if (colorCompare !== 0) return colorCompare;
    return compareSizes(a.size, b.size);
  });
}
