import { compareSizes } from "@/utils/sizeSort";

export type PurchaseSearchVariantLike = {
  id: string;
  product_id: string;
  product_name: string;
  brand: string;
  category?: string;
  style: string;
  color: string;
  size: string;
  barcode: string;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  size_range?: string | null;
  /** The product's size group (products.size_group_id); rows of different groups never merge. */
  size_group_id?: string | null;
  size_group_name?: string | null;
  /** Every colour in the row (set by grouping), so a row with several colours still shows them. */
  colors?: string[];
  /**
   * Every size group in the row (set by grouping). The list keeps one row per article; the size
   * grid divides the sizes by group after the row is picked (Tausif, 17 Dec 2026).
   */
  size_group_names?: string[];
  groupedVariantCount?: number;
  groupedProductIds?: string[];
  /** How many distinct MRP tiers exist for this name+brand+style (when show_mrp splits). */
  groupedMrpTierCount?: number;
  /**
   * Rate tier of this row (Buy / Sale), set when the product has the same size at more than one
   * rate (a repurchase at a new rate makes a new size row with its own barcode). Picking the row
   * opens only that rate's sizes.
   */
  rateTier?: { pur: number; sale: number };
  /** How many rate tiers this name+brand+style (and MRP tier) has (rows shown for it). */
  groupedRateTierCount?: number;
  /** When the size row was made / last bought (newest rate first). */
  created_at?: string | null;
  last_purchase_date?: string | null;
  /** True when variants in the collapsed row have more than one sale_price. */
  salePricesDiffer?: boolean;
  /** Lowest / highest rates across the collapsed row (set by grouping). */
  mrpMin?: number;
  mrpMax?: number;
  purPriceMin?: number;
  purPriceMax?: number;
  salePriceMin?: number;
  salePriceMax?: number;
};

export type GroupPurchaseSearchOptions = {
  /**
   * Org `purchase_settings.show_mrp`. When true and a style group has ≥2 distinct
   * MRP values, emit one row per MRP tier. Otherwise collapse to a single row.
   */
  showMrp?: boolean;
};

function norm(value: string | null | undefined): string {
  return (value || "").trim().toLowerCase();
}

/** Style identity for purchase search grouping: name + brand + style (no color). */
export function purchaseStyleKey(
  v: Pick<PurchaseSearchVariantLike, "product_name" | "brand" | "style">,
): string {
  return [norm(v.product_name), norm(v.brand), norm(v.style)].join("||");
}

/**
 * @deprecated Color is no longer part of the grouping key. Prefer `purchaseStyleKey`.
 * Kept so older call sites that still pass color keep compiling; color is ignored.
 */
export function purchaseStyleColorKey(
  v: Pick<PurchaseSearchVariantLike, "product_name" | "brand" | "style" | "color">,
): string {
  return purchaseStyleKey(v);
}

function mrpBucket(mrp?: number): string {
  return (Math.round((Number(mrp) || 0) * 100) / 100).toFixed(2);
}

function moneyBucket(value?: number): string {
  return mrpBucket(value);
}

/**
 * Row key for a single variant once MRP-split policy is known.
 * Prefer `groupPurchaseSearchByProductMaster` for lists — split depends on siblings.
 */
export function purchaseProductMasterKey(
  v: Pick<PurchaseSearchVariantLike, "product_name" | "brand" | "style" | "mrp">,
  opts?: { includeMrpTier?: boolean },
): string {
  const style = purchaseStyleKey(v);
  if (opts?.includeMrpTier) return [style, mrpBucket(v.mrp)].join("||");
  return style;
}

function sizeRangeFromSizes(sizes: string[]): string | null {
  const unique = [...new Set(sizes.map((s) => String(s ?? "").trim()).filter(Boolean))].sort(compareSizes);
  if (unique.length === 0) return null;
  if (unique.length === 1) return unique[0];
  return `${unique[0]}-${unique[unique.length - 1]}`;
}

function rateRange(values: Array<number | null | undefined>): { min: number; max: number } {
  const nums = values.map((v) => Number(v) || 0);
  return { min: Math.min(...nums), max: Math.max(...nums) };
}

/** Distinct colours of the rows (first spelling kept, "-" left out), in a stable order. */
function distinctColorsOf(group: ReadonlyArray<Pick<PurchaseSearchVariantLike, "color">>): string[] {
  const seen = new Map<string, string>();
  for (const g of group) {
    const raw = String(g.color ?? "").trim();
    const key = norm(raw);
    if (!key || key === "-" || seen.has(key)) continue;
    seen.set(key, raw);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function finalizeGroup<T extends PurchaseSearchVariantLike>(group: T[]): T {
  const representative = group[0];
  const mrpRange = rateRange(group.map((g) => g.mrp));
  const purRange = rateRange(group.map((g) => g.pur_price));
  const saleRange = rateRange(group.map((g) => g.sale_price));
  const ranges = {
    mrpMin: mrpRange.min,
    mrpMax: mrpRange.max,
    purPriceMin: purRange.min,
    purPriceMax: purRange.max,
    salePriceMin: saleRange.min,
    salePriceMax: saleRange.max,
  };
  const productIds = [...new Set(group.map((g) => g.product_id).filter(Boolean))];
  const groupedProductIds = productIds.length > 0 ? productIds : [representative.product_id];
  const salePricesDiffer =
    group.length > 1 && new Set(group.map((g) => moneyBucket(g.sale_price))).size > 1;
  const colors = distinctColorsOf(group);
  const multiColor = colors.length > 1;
  const size_group_names = [
    ...new Set(group.map((g) => String(g.size_group_name ?? "").trim()).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (group.length === 1) {
    return {
      ...representative,
      colors,
      size_group_names,
      groupedVariantCount: 1,
      groupedProductIds,
      salePricesDiffer: false,
      ...ranges,
    };
  }

  return {
    ...representative,
    size: "",
    barcode: "",
    // Avoid implying a single colour when the row spans several.
    color: multiColor ? "" : representative.color || colors[0] || "",
    colors,
    size_group_names,
    // The sizes this row really has, smallest first (the group's own list can be out of order,
    // which showed "7-6").
    size_range: sizeRangeFromSizes(group.map((g) => g.size)) || representative.size_range,
    groupedVariantCount: group.length,
    groupedProductIds,
    salePricesDiffer,
    ...ranges,
  };
}

/**
 * One dropdown row per product master (name+brand+style), optionally split by MRP
 * when `showMrp` is on and the group has ≥2 distinct MRP values.
 */
export function groupPurchaseSearchByProductMaster<T extends PurchaseSearchVariantLike>(
  results: T[],
  options: GroupPurchaseSearchOptions = {},
): T[] {
  const showMrp = options.showMrp === true;

  const styleBuckets = new Map<string, T[]>();
  for (const row of results) {
    const key = purchaseStyleKey(row) || row.product_id || row.id;
    const list = styleBuckets.get(key);
    if (list) list.push(row);
    else styleBuckets.set(key, [row]);
  }

  const finalGroups: T[][] = [];
  for (const styleGroup of styleBuckets.values()) {
    const distinctMrps = new Set(styleGroup.map((g) => mrpBucket(g.mrp)));
    if (showMrp && distinctMrps.size >= 2) {
      const byMrp = new Map<string, T[]>();
      for (const row of styleGroup) {
        const k = mrpBucket(row.mrp);
        const list = byMrp.get(k);
        if (list) list.push(row);
        else byMrp.set(k, [row]);
      }
      for (const sub of byMrp.values()) finalGroups.push(sub);
    } else {
      finalGroups.push(styleGroup);
    }
  }

  const grouped = finalGroups.map((group) => finalizeGroup(group));

  const tierCounts = new Map<string, number>();
  for (const row of grouped) {
    const styleKey = purchaseStyleKey(row);
    tierCounts.set(styleKey, (tierCounts.get(styleKey) || 0) + 1);
  }
  const withMrpTiers = grouped.map((row) => ({
    ...row,
    groupedMrpTierCount: tierCounts.get(purchaseStyleKey(row)) || 1,
  }));

  // Same size at more than one rate (MRP alike): one row per rate, newest rate first, so the
  // shop picks the rate it is buying at (Dec 2026: "09 WINE ROOM" Buy 390–435 / Sale 520–580
  // loaded 520 and the shop wanted 580).
  const out: T[] = [];
  withMrpTiers.forEach((row, i) => {
    const members = finalGroups[i];
    const tiers = splitByRateWhenSizesRepeat(members);
    if (tiers.length < 2) {
      out.push(row);
      return;
    }
    for (const tier of tiers) {
      const t = finalizeGroup(tier);
      out.push({
        ...t,
        groupedMrpTierCount: row.groupedMrpTierCount,
        rateTier: { pur: Number(t.pur_price) || 0, sale: Number(t.sale_price) || 0 },
        groupedRateTierCount: tiers.length,
      });
    }
  });
  return out;
}

/** yyyy-mm-dd / ISO time of the newest of the size row's dates (0 when none). */
export function variantFreshness(v: { created_at?: string | null; last_purchase_date?: string | null }): number {
  const times = [v.created_at, v.last_purchase_date].map((d) => (d ? Date.parse(d) : NaN)).filter(Number.isFinite);
  return times.length ? Math.max(...times) : 0;
}

const rateBucket = (v: { pur_price?: number | null; sale_price?: number | null }) =>
  `${moneyBucket(v.pur_price ?? 0)}|${moneyBucket(v.sale_price ?? 0)}`;

/**
 * Split one row's sizes by rate (Buy + Sale) — only when some size (and colour) is there at more
 * than one rate. Sizes priced differently by size alone stay one row. Newest rate first.
 */
function splitByRateWhenSizesRepeat<T extends PurchaseSearchVariantLike>(group: T[]): T[][] {
  const ratesBySize = new Map<string, Set<string>>();
  for (const v of group) {
    // Size "2" of the kids 2-5 group and size "2" of the 1-13 group are different sizes, not one
    // size at two rates.
    const key = `${norm(v.color)}||${v.size_group_id || ""}||${norm(v.size)}`;
    const set = ratesBySize.get(key) ?? new Set<string>();
    set.add(rateBucket(v));
    ratesBySize.set(key, set);
  }
  if (![...ratesBySize.values()].some((s) => s.size > 1)) return [group];
  const byRate = new Map<string, T[]>();
  for (const v of group) {
    const k = rateBucket(v);
    const list = byRate.get(k);
    if (list) list.push(v);
    else byRate.set(k, [v]);
  }
  const newest = (tier: T[]) => Math.max(...tier.map(variantFreshness));
  return [...byRate.values()].sort(
    (a, b) => newest(b) - newest(a) || (Number(b[0].sale_price) || 0) - (Number(a[0].sale_price) || 0),
  );
}

/** Which sizes a picked row stands for: its MRP tier and / or rate tier (undefined: all). */
export type PurchaseTierFilter = { mrp?: number; rate?: { pur: number; sale: number } };

export function purchaseGroupTierFilter(
  v: Pick<PurchaseSearchVariantLike, "mrp" | "groupedMrpTierCount" | "rateTier">,
): PurchaseTierFilter | undefined {
  const mrp = purchaseGroupMrpFilter(v);
  if (mrp == null && !v.rateTier) return undefined;
  return { ...(mrp != null ? { mrp } : {}), ...(v.rateTier ? { rate: v.rateTier } : {}) };
}

/** The sizes of one tier; all of them when the filter matches none (prices changed since). */
export function filterVariantsToTier<T extends { mrp?: number | null; pur_price?: number | null; sale_price?: number | null }>(
  rows: readonly T[],
  filter: PurchaseTierFilter | undefined,
): T[] {
  if (!filter) return [...rows];
  const matching = rows.filter(
    (v) =>
      (filter.mrp == null || mrpBucket(v.mrp ?? 0) === mrpBucket(filter.mrp)) &&
      (!filter.rate || rateBucket(v) === rateBucket({ pur_price: filter.rate.pur, sale_price: filter.rate.sale })),
  );
  return matching.length > 0 ? matching : [...rows];
}

/** Pass MRP into size-grid / +All only when this row is one of several MRP tiers. */
export function purchaseGroupMrpFilter(
  v: Pick<PurchaseSearchVariantLike, "mrp" | "groupedMrpTierCount">,
): number | undefined {
  return (v.groupedMrpTierCount ?? 1) > 1 ? v.mrp : undefined;
}

function formatRate(value: number): string {
  return `₹${(Number(value) || 0).toFixed(2)}`;
}

/** "₹195.65", or "₹180.00 – ₹210.00" when the grouped sizes have different rates. */
export function purchaseRateLabel(
  value: number | null | undefined,
  min?: number,
  max?: number,
): string {
  if (min != null && max != null && moneyBucket(min) !== moneyBucket(max)) {
    return `${formatRate(min)} – ${formatRate(max)}`;
  }
  return formatRate(Number(value) || 0);
}

/** MRP / Buy / Sale text for a grouped purchase search row (always filled). */
export function purchaseSearchRateLabels(
  v: Pick<
    PurchaseSearchVariantLike,
    | "mrp"
    | "pur_price"
    | "sale_price"
    | "mrpMin"
    | "mrpMax"
    | "purPriceMin"
    | "purPriceMax"
    | "salePriceMin"
    | "salePriceMax"
  >,
): { mrp: string; buy: string; sale: string } {
  return {
    mrp: purchaseRateLabel(v.mrp, v.mrpMin, v.mrpMax),
    buy: purchaseRateLabel(v.pur_price, v.purPriceMin, v.purPriceMax),
    sale: purchaseRateLabel(v.sale_price, v.salePriceMin, v.salePriceMax),
  };
}

/**
 * Wholesale "search shows product name only" (Settings → Purchase): one row per product name and
 * MRP (Tausif, 25 Dec 2026: "1990" showed "MRP ₹2845.00 – ₹2945.00"; the shop wants one line for
 * MRP 2845 and one for 2945). The rows of one name and MRP (rate tiers, size groups) become
 * one row holding every product of them. When a name has two or more MRPs, picking a line opens
 * the size window with only that MRP's sizes; with one MRP it opens all of them.
 * Pass rows grouped with `showMrp: true`, so each row has one MRP. A row still spanning several
 * MRPs is put under its lowest. Order: names keep the place of their first row, MRPs lowest first.
 * Brand is part of the key (Tausif, 29 Dec 2026: JINDAL "4011" of two brands showed as plain
 * "4011" lines; the search row now shows the brand, so one brand's line opens only its products).
 */
export function mergePurchaseSearchByName<T extends PurchaseSearchVariantLike>(rows: readonly T[]): T[] {
  const byName = new Map<string, Map<string, T>>();
  const nameKey = (r: T) =>
    [r.product_name, r.brand].map((x) => String(x || "").trim().toUpperCase()).join("||");
  for (const r of rows) {
    const k = nameKey(r);
    const ids = r.groupedProductIds && r.groupedProductIds.length > 0 ? r.groupedProductIds : [r.product_id];
    const rowMrps = [r.mrpMin ?? r.mrp, r.mrpMax ?? r.mrp].map((n) => Number(n) || 0);
    const mrp = Math.min(...rowMrps.filter((n) => n > 0), Infinity);
    const mrpValue = Number.isFinite(mrp) ? mrp : 0;
    const mrpKey = mrpBucket(mrpValue);
    let tiers = byName.get(k);
    if (!tiers) {
      tiers = new Map<string, T>();
      byName.set(k, tiers);
    }
    const prev = tiers.get(mrpKey);
    if (!prev) {
      tiers.set(mrpKey, {
        ...r,
        mrp: mrpValue,
        groupedProductIds: [...new Set(ids)],
        groupedMrpTierCount: undefined,
        groupedRateTierCount: undefined,
        rateTier: undefined,
        // Several sizes / colours: always open the size window.
        groupedVariantCount: Math.max(2, r.groupedVariantCount ?? 1),
        mrpMin: mrpValue,
        mrpMax: mrpValue,
      });
      continue;
    }
    tiers.set(mrpKey, {
      ...prev,
      groupedProductIds: [...new Set([...(prev.groupedProductIds ?? []), ...ids])],
      groupedVariantCount: (prev.groupedVariantCount ?? 1) + (r.groupedVariantCount ?? 1),
    });
  }
  const out: T[] = [];
  for (const tiers of byName.values()) {
    const list = [...tiers.values()].sort((a, b) => (Number(a.mrp) || 0) - (Number(b.mrp) || 0));
    for (const row of list) {
      // Two or more MRPs: the line stands for its MRP only (size window filters to it).
      out.push(list.length > 1 ? { ...row, groupedMrpTierCount: list.length } : row);
    }
  }
  return out;
}
