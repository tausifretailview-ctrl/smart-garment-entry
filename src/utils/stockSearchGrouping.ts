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
  if (readStockSearchByArticle(saleSettings)) return false;
  return (saleSettings as Record<string, unknown> | null | undefined)?.[STOCK_SEARCH_BY_SIZE_GROUP_SETTING] === true;
}

/**
 * Settings → Field Sales → "Search by article only (all brands and size groups together)".
 *
 * KS Footwear (Dec 2026): each brand of TENIS has its own size group (Paragon 3-8, Record 3-9,
 * Record 1S-7S, Binny none), so "by article and size group" still listed TENIS once per brand.
 * With this on, Size Stock lists TENIS once: the stock sheet has a row per brand and colour, every
 * size of every brand as a column, and the Total adds up each size across the brands. The Field
 * Sales search lists one result per name (its usual way), not split by size group.
 * It wins over both size-group options.
 */
export const STOCK_SEARCH_BY_ARTICLE_SETTING = "stock_search_by_article" as const;

export function readStockSearchByArticle(saleSettings: unknown): boolean {
  return (saleSettings as Record<string, unknown> | null | undefined)?.[STOCK_SEARCH_BY_ARTICLE_SETTING] === true;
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
  /** "Show each size group as its own result": brands stay apart, size groups too. */
  splitBySizeGroup = false,
  /** "Search by article only": one result per name, all brands and size groups. */
  byArticle = false,
): string {
  if (byArticle) return normName(p.product_name);
  if (bySizeGroup) return `${normName(p.product_name)}||sg:${p.size_group_id ?? ""}`;
  const key = `${norm(p.product_name)}||${norm(p.brand)}||${norm(p.category)}||${norm(p.style)}`;
  return splitBySizeGroup ? `${key}||sg:${p.size_group_id ?? ""}` : key;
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

/**
 * Settings → Field Sales → "Show each size group of a product as its own search result".
 *
 * A product keeps one size group ("1-6") but can hold sizes of another one too (SHOES-KS-2026:
 * sizes 1-11, saved with group "1-6", the shop also has a "7-11" group). With this on, Size Stock
 * and the Field Sales search list it twice, "1-6" and "7-11", and each shows only its own sizes.
 * The "all brands together" option above splits the same way.
 */
export const STOCK_SEARCH_SPLIT_SIZE_GROUPS_SETTING = "stock_search_split_size_groups" as const;

export function readStockSearchSplitSizeGroups(saleSettings: unknown): boolean {
  if (readStockSearchByArticle(saleSettings)) return false;
  const s = saleSettings as Record<string, unknown> | null | undefined;
  return s?.[STOCK_SEARCH_SPLIT_SIZE_GROUPS_SETTING] === true || s?.[STOCK_SEARCH_BY_SIZE_GROUP_SETTING] === true;
}

/** A size group as the shop saved it (size_groups row: sizes is a JSON list). */
export type SizeGroupDef = { id: string; group_name?: string | null; sizes?: unknown };

/** A size as the size grid compares it ("08" = "8", " 6 " = "6", "xl" = "XL"). */
export function groupSizeKey(size: unknown): string {
  const raw =
    typeof size === "string" || typeof size === "number"
      ? String(size)
      : String((size as { size?: unknown; name?: unknown } | null)?.size ?? (size as { name?: unknown } | null)?.name ?? "");
  const upper = raw.trim().toUpperCase();
  return /^\d+$/.test(upper) ? String(parseInt(upper, 10)) : upper;
}

function groupSizeSet(group: SizeGroupDef | undefined): Set<string> {
  const list = Array.isArray(group?.sizes) ? (group!.sizes as unknown[]) : [];
  return new Set(list.map(groupSizeKey).filter(Boolean));
}

/**
 * Which size group each of a product's sizes belongs to (size key → size group id).
 *
 * Sizes in the product's own group stay with it. The rest go to the shop's group that holds most
 * of them (then the smaller group, then by name), again until none is left; a size in no group
 * stays with the product's own group. A product with no size group is not split.
 */
export function splitSizesBySizeGroup(
  ownGroupId: string | null | undefined,
  sizes: ReadonlyArray<string | null | undefined>,
  groups: ReadonlyArray<SizeGroupDef>,
): Map<string, string | null> {
  const own = ownGroupId ?? null;
  const keys = [...new Set(sizes.map(groupSizeKey).filter(Boolean))];
  const out = new Map<string, string | null>(keys.map((k) => [k, own]));
  if (!own) return out;
  const ownSizes = groupSizeSet(groups.find((g) => g.id === own));
  let left = keys.filter((k) => !ownSizes.has(k));
  if (ownSizes.size === 0 || left.length === 0) return out;

  const candidates = groups
    .filter((g) => g.id !== own)
    .map((g) => ({ id: g.id, name: String(g.group_name ?? ""), sizes: groupSizeSet(g) }))
    .filter((g) => g.sizes.size > 0);
  while (left.length > 0) {
    let best: (typeof candidates)[number] | null = null;
    let bestHits = 0;
    for (const g of candidates) {
      const hits = left.filter((k) => g.sizes.has(k)).length;
      if (hits === 0) continue;
      if (
        !best ||
        hits > bestHits ||
        (hits === bestHits && g.sizes.size < best.sizes.size) ||
        (hits === bestHits && g.sizes.size === best.sizes.size && (g.name.localeCompare(best.name) || g.id.localeCompare(best.id)) < 0)
      ) {
        best = g;
        bestHits = hits;
      }
    }
    if (!best) break;
    const chosen = best;
    for (const k of left) if (chosen.sizes.has(k)) out.set(k, chosen.id);
    left = left.filter((k) => !chosen.sizes.has(k));
    candidates.splice(candidates.indexOf(chosen), 1);
  }
  return out;
}

/** The size groups a split gives, in the order their sizes first come (own group first). */
export function sizeGroupsOfSplit(split: ReadonlyMap<string, string | null>, ownGroupId: string | null | undefined): Array<string | null> {
  const seen = new Set<string | null>();
  if (split.size > 0 && [...split.values()].includes(ownGroupId ?? null)) seen.add(ownGroupId ?? null);
  for (const g of split.values()) seen.add(g);
  return [...seen];
}
