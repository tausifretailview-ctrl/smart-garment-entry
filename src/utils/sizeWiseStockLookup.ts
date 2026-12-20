import { sizeMatrixKey } from "@/utils/sizeSort";

/**
 * Article code = the product name up to and including the first hyphen part
 * that has a digit in it. The same shoe is often re-created as several product
 * rows ("PUL228", "PUL228-PUL-RLX-LD") and under different style codes.
 *
 * Dec 2026 (JINDAL): "Ortho-2303" used to give just "ORTHO", so the Sale Order
 * pick list added up the stock of every "Ortho-…" article of that brand and
 * colour (Ortho-71, Ortho-2303, …). A word part with no digit is a model name,
 * not the code, so we keep going until the number: "ORTHO-2303".
 */
export function articleCodeKey(productName?: string | null): string {
  const raw = (productName ?? "").trim().toUpperCase();
  const parts = raw.split("-").map((p) => p.trim());
  const taken: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    taken.push(part);
    if (/\d/.test(part)) return taken.join("-");
  }
  // No number anywhere: the whole name is the article.
  return raw;
}

/** Pick-list grouping: article code + brand + colour (style deliberately ignored). */
export function articleStockGroupKey(
  productName?: string | null,
  brand?: string | null,
  color?: string | null,
): string {
  const n = (v?: string | null) => (v ?? "").trim().toUpperCase();
  return `${articleCodeKey(productName)}|${n(brand)}|${n(color)}`;
}

/** Same grouping as Stock Report Size-wise tab: name + brand + colour + style. */
export function sizeWiseStockGroupKey(
  productName?: string | null,
  brand?: string | null,
  color?: string | null,
  style?: string | null,
): string {
  const n = (v?: string | null) => (v ?? "").trim().toUpperCase();
  return `${n(productName)}|${n(brand)}|${n(color)}|${n(style)}`;
}

export type SizeWiseStockVariantRow = {
  product_name?: string | null;
  brand?: string | null;
  color?: string | null;
  style?: string | null;
  size?: string | null;
  stock_qty?: number | null;
};

/**
 * Sum on-hand stock_qty the same way Size-wise Stock Report does
 * (all barcodes / product rows that share name+brand+colour+style).
 */
export function aggregateSizeWiseStock(
  variants: SizeWiseStockVariantRow[],
): Map<string, Map<string, number>> {
  const byGroup = new Map<string, Map<string, number>>();
  for (const v of variants) {
    const group = sizeWiseStockGroupKey(v.product_name, v.brand, v.color, v.style);
    const size = sizeMatrixKey(v.size);
    if (!byGroup.has(group)) byGroup.set(group, new Map());
    const sizes = byGroup.get(group)!;
    sizes.set(size, (sizes.get(size) ?? 0) + (Number(v.stock_qty) || 0));
  }
  return byGroup;
}

/**
 * Pick-list aggregation: sum on-hand stock_qty per article code + brand + colour,
 * merging duplicate product rows that differ only by style / name suffix.
 */
export function aggregateArticleStock(
  variants: SizeWiseStockVariantRow[],
): Map<string, Map<string, number>> {
  const byGroup = new Map<string, Map<string, number>>();
  for (const v of variants) {
    const group = articleStockGroupKey(v.product_name, v.brand, v.color);
    const size = sizeMatrixKey(v.size);
    if (!byGroup.has(group)) byGroup.set(group, new Map());
    const sizes = byGroup.get(group)!;
    sizes.set(size, (sizes.get(size) ?? 0) + (Number(v.stock_qty) || 0));
  }
  return byGroup;
}

export function articleSizeStockList(
  byGroup: Map<string, Map<string, number>>,
  productName?: string | null,
  brand?: string | null,
  color?: string | null,
): { size: string; qty: number }[] {
  const sizes = byGroup.get(articleStockGroupKey(productName, brand, color));
  if (!sizes) return [];
  return Array.from(sizes.entries()).map(([size, qty]) => ({ size, qty }));
}

export function sizeStockListForGroup(
  byGroup: Map<string, Map<string, number>>,
  productName?: string | null,
  brand?: string | null,
  color?: string | null,
  style?: string | null,
): { size: string; qty: number }[] {
  const sizes = byGroup.get(sizeWiseStockGroupKey(productName, brand, color, style));
  if (!sizes) return [];
  return Array.from(sizes.entries()).map(([size, qty]) => ({ size, qty }));
}
