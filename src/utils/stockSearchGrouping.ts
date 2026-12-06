/**
 * Settings → Field Sales → "Search by article and size group (all brands together)".
 *
 * Off (default): Size Stock (computer) lists one result per name + brand + category + style, so
 * an article sold under several brands shows several times (KS Footwear: "TENIS" four times —
 * Binny, Paragon, Record, Paragon). Field Sales lists one result per name, all size groups mixed.
 *
 * On: both list one result per article name + size group, with every brand of that size group in
 * it ("TENIS · 6-10", "TENIS · 1S-7S", ...). The stock sheet still shows a row per brand and
 * colour, and its Total adds them up. Products with no size group are one more result.
 *
 * Only products that keep their sizes inside one product are grouped this way. A shop that saves
 * every size as its own product ("1990 8 BROWN") keeps the article grouping of salesmanArticle.ts.
 */
export const STOCK_SEARCH_BY_SIZE_GROUP_SETTING = "stock_search_by_size_group" as const;

export function readStockSearchBySizeGroup(saleSettings: unknown): boolean {
  return (saleSettings as Record<string, unknown> | null | undefined)?.[STOCK_SEARCH_BY_SIZE_GROUP_SETTING] === true;
}

/** A product name compared without capitals or extra spaces ("TENIS " = "tenis"). */
const normName = (v: string | null | undefined) => String(v ?? "").replace(/\s+/g, " ").trim().toUpperCase();
const norm = (v: string | null | undefined) => String(v ?? "").trim().toLowerCase();

/** Size Stock (computer): which search results are shown as one. */
export function sizeStockResultKey(
  p: {
    product_name: string | null;
    brand?: string | null;
    category?: string | null;
    style?: string | null;
    size_group_id?: string | null;
  },
  bySizeGroup: boolean,
): string {
  if (bySizeGroup) return `${normName(p.product_name)}||sg:${p.size_group_id ?? ""}`;
  return `${norm(p.product_name)}||${norm(p.brand)}||${norm(p.category)}||${norm(p.style)}`;
}

/** Field Sales search: the group of a product whose name holds no size. */
export function fieldSalesNameGroupKey(productName: string | null | undefined, sizeGroupId: string | null | undefined, bySizeGroup: boolean): string {
  const base = `name:${normName(productName)}`;
  return bySizeGroup ? `${base}|sg:${sizeGroupId ?? ""}` : base;
}

/** Brands of a grouped result, for its subtitle ("PARAGON / RECORD"). */
export function joinBrands(brands: ReadonlyArray<string | null | undefined>): string {
  const seen = new Map<string, string>();
  for (const b of brands) {
    const t = String(b ?? "").trim();
    if (t && !seen.has(t.toUpperCase())) seen.set(t.toUpperCase(), t);
  }
  return [...seen.values()].join(" / ");
}
