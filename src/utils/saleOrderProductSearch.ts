import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { supabase } from "@/integrations/supabase/client";
import {
  buildProductTextOrFilter,
  compactProductToken,
  expandProductSearchTerms,
  leadingProductToken,
  matchesCompactProductSearch,
  matchesProductSearchFields,
  matchesProductTokenBoundary,
  scoreProductSearchMatch,
} from "@/utils/productSearch";
import { resolveVariantColor } from "@/utils/resolveVariantColor";
import { groupSizeKey, splitSizesBySizeGroup, type SizeGroupDef } from "@/utils/stockSearchGrouping";
import { compareSizes } from "@/utils/sizeSort";

export const VARIANT_SEARCH_SELECT = `
  id, size, pur_price, sale_price, mrp, barcode, color, stock_qty, product_id,
  products (id, product_name, brand, category, style, color, hsn_code, gst_per, uom, size_group_id)
`;

export type SaleOrderVariantSearchResult = {
  id: string;
  product_id: string;
  size: string;
  sale_price: number;
  mrp: number;
  barcode: string;
  stock_qty: number;
  product_name: string;
  brand: string;
  category: string;
  color: string;
  style: string;
  gst_per: number;
  hsn_code: string;
  uom?: string;
  size_range?: string | null;
  size_group_id?: string | null;
};

export type SaleOrderProductSearchGroup = {
  productName: string;
  brand: string;
  category: string;
  style: string;
  gst_per: number;
  hsn_code: string;
  uom?: string;
  productIds: string[];
  representative: SaleOrderVariantSearchResult;
  variants: SaleOrderVariantSearchResult[];
  totalStock: number;
  sizeCount: number;
  colorCount: number;
  colors: string[];
  size_range?: string | null;
  /**
   * Set when the search is split by size group (Settings → "Show each size group of a product as
   * its own search result"): this result holds only the sizes of this group (null: no group).
   * Undefined: not split, every size of the products.
   */
  sizeGroupId?: string | null;
  sizeGroupName?: string | null;
};

export function buildSaleOrderProductGroupKey(
  v: Pick<SaleOrderVariantSearchResult, "product_name" | "brand" | "category" | "style">,
  searchTerm?: string,
): string {
  const term = searchTerm?.trim().toLowerCase();
  if (term && term.length >= 2) {
    if (matchesProductSearchFields(v, term)) {
      const lead = leadingProductToken(v.product_name);
      return `search:${compactProductToken(lead || v.product_name)}||${(v.brand || "").trim().toLowerCase()}`;
    }
  }
  const brand = (v.brand || "").trim().toLowerCase();
  const style = (v.style || "").trim().toLowerCase();
  const category = (v.category || "").trim().toLowerCase();
  if (style) return `family:${brand}||${style}||${category}`;
  const name = (v.product_name || "").trim().toLowerCase();
  return `name:${name}||${brand}||${category}`;
}

function sizeRangeFromGroup(sizes: string[] | undefined | null): string | null {
  if (!sizes?.length) return null;
  return sizes.length > 1 ? `${sizes[0]}-${sizes[sizes.length - 1]}` : sizes[0];
}

function mapVariantSearchRow(v: any): SaleOrderVariantSearchResult {
  return {
    id: v.id,
    product_id: v.products?.id || v.product_id || "",
    size: v.size,
    sale_price: v.sale_price,
    mrp: v.mrp || 0,
    barcode: v.barcode || "",
    stock_qty: v.stock_qty || 0,
    product_name: v.products?.product_name || "",
    brand: v.products?.brand || "",
    category: v.products?.category || "",
    color: resolveVariantColor(v.color, v.products?.color),
    style: v.products?.style || "",
    gst_per: v.products?.gst_per || 0,
    hsn_code: v.products?.hsn_code || "",
    uom: v.products?.uom,
    size_group_id: v.products?.size_group_id ?? null,
  };
}

function attachSizeRangesToResults(
  rows: any[],
  sizeGroupsMap: Record<string, { sizes: string[] }>,
): SaleOrderVariantSearchResult[] {
  return rows.map((v) => {
    const mapped = mapVariantSearchRow(v);
    const sizeGroupId = v.products?.size_group_id as string | undefined;
    const sizeGroup = sizeGroupId ? sizeGroupsMap[sizeGroupId] : null;
    return {
      ...mapped,
      size_range: sizeRangeFromGroup(sizeGroup?.sizes),
    };
  });
}

export function groupVariantsByProductFamily(
  results: SaleOrderVariantSearchResult[],
  searchTerm?: string,
): SaleOrderProductSearchGroup[] {
  const productMap = new Map<
    string,
    {
      productIds: Set<string>;
      variants: SaleOrderVariantSearchResult[];
      colors: Set<string>;
      totalStockFromSample: number;
    }
  >();

  for (const r of results) {
    const groupKey = buildSaleOrderProductGroupKey(r, searchTerm);
    if (!groupKey) continue;
    if (!productMap.has(groupKey)) {
      productMap.set(groupKey, {
        productIds: new Set([r.product_id]),
        variants: [r],
        colors: new Set(r.color ? [r.color] : []),
        totalStockFromSample: r.stock_qty || 0,
      });
      continue;
    }
    const group = productMap.get(groupKey)!;
    group.productIds.add(r.product_id);
    if (r.color) group.colors.add(r.color);
    if (!group.variants.some((v) => v.id === r.id)) {
      group.variants.push(r);
      group.totalStockFromSample += r.stock_qty || 0;
    }
  }

  return Array.from(productMap.values()).map((group) => {
    const representative = group.variants.reduce(
      (best, v) => ((v.stock_qty || 0) > (best.stock_qty || 0) ? v : best),
      group.variants[0],
    );
    const uniqueSizes = new Set(group.variants.map((v) => v.size).filter(Boolean));
    return {
      productName: representative.product_name,
      brand: representative.brand,
      category: representative.category,
      style: representative.style,
      gst_per: representative.gst_per,
      hsn_code: representative.hsn_code,
      uom: representative.uom,
      productIds: Array.from(group.productIds),
      representative,
      variants: group.variants,
      totalStock: group.totalStockFromSample,
      sizeCount: uniqueSizes.size || group.variants.length,
      colorCount: group.colors.size,
      colors: Array.from(group.colors),
      size_range: representative.size_range,
    };
  });
}

async function sumVariantStockForProducts(orgId: string, productIds: string[]): Promise<number> {
  if (!productIds.length) return 0;
  const { data, error } = await supabase
    .from("product_variants")
    .select("stock_qty")
    .eq("organization_id", orgId)
    .eq("active", true)
    .is("deleted_at", null)
    .in("product_id", productIds);
  if (error) {
    console.error("sumVariantStockForProducts failed", error);
    return 0;
  }
  return (data || []).reduce((sum, row) => sum + Number(row.stock_qty || 0), 0);
}

export async function enrichSaleOrderSearchGroups(
  orgId: string,
  groups: SaleOrderProductSearchGroup[],
  rawQuery: string,
): Promise<SaleOrderProductSearchGroup[]> {
  const expandedTerms = expandProductSearchTerms(rawQuery);
  const primaryTerm = expandedTerms[0] || rawQuery.trim().toLowerCase();
  if (!primaryTerm || groups.length === 0) return groups;

  const productOrFilter = buildProductTextOrFilter(expandedTerms);
  const { data: matchingProducts } = productOrFilter
    ? await supabase
        .from("products")
        .select("id, product_name, brand, category, style, color")
        .eq("organization_id", orgId)
        .eq("status", "active")
        .is("deleted_at", null)
        .or(productOrFilter)
    : { data: [] as { id: string; product_name: string; brand: string | null; category: string | null; style: string | null; color: string | null }[] };

  return Promise.all(
    groups.map(async (group) => {
      const key = buildSaleOrderProductGroupKey(group.representative, rawQuery);
      const mergedIds = new Set(group.productIds);
      for (const p of matchingProducts || []) {
        if (
          buildSaleOrderProductGroupKey(
            {
              product_name: p.product_name,
              brand: p.brand || "",
              category: p.category || "",
              style: p.style || "",
            },
            rawQuery,
          ) === key
        ) {
          mergedIds.add(p.id);
        }
      }
      const productIds = Array.from(mergedIds);
      const totalStock = await sumVariantStockForProducts(orgId, productIds);

      const colors = new Set(group.colors);
      for (const p of matchingProducts || []) {
        if (mergedIds.has(p.id) && p.color) colors.add(p.color);
      }

      return {
        ...group,
        productIds,
        totalStock,
        colorCount: colors.size,
        colors: Array.from(colors),
      };
    }),
  );
}

/** Server-side variant search — barcode, compact token, size-group aware. */
export async function searchSaleOrderVariants(
  orgId: string,
  rawQuery: string,
): Promise<SaleOrderVariantSearchResult[]> {
  const normalized = rawQuery.trim().toLowerCase().replace(/[%_(),."']/g, "");
  if (!normalized) return [];

  const expandedTerms = expandProductSearchTerms(rawQuery);
  const searchTerms = normalized.split(/\s+/).filter(Boolean);
  const compactQuery = compactProductToken(rawQuery);

  let productIds: string[] = [];
  const strictProductIds: string[] = [];

  // The barcode/colour lookup does not depend on the product match, so start it
  // now and let it run alongside the products query (one round trip saved).
  const barcodeOrTerms = expandedTerms
    .map((term) => {
      const safe = term.replace(/[%_]/g, "");
      if (!safe) return [];
      return [`barcode.ilike.${pgFilterValue(`%${safe}%`)}`, `color.ilike.${pgFilterValue(`%${safe}%`)}`];
    })
    .flat()
    .join(",");

  // Supabase queries are lazy: calling .then() here is what sends the request now.
  const barcodeVariantsPromise: PromiseLike<{ data: any[] | null }> = barcodeOrTerms
    ? supabase
        .from("product_variants")
        .select(VARIANT_SEARCH_SELECT)
        .eq("active", true)
        .is("deleted_at", null)
        .eq("organization_id", orgId)
        .or(barcodeOrTerms)
        .order("stock_qty", { ascending: false })
        .limit(50)
        .then(({ data }) => ({ data: (data as any[] | null) ?? null }))
    : Promise.resolve({ data: [] as any[] });

  // One 4-field contains ILIKE (trigram-friendly). Token-boundary ranking
  // is classified client-side — do not fire the 28-OR PostgREST filter.
  const productOrFilter = buildProductTextOrFilter(expandedTerms);
  if (productOrFilter) {
    const { data: matchingProducts } = await supabase
      .from("products")
      .select("id, product_name, brand, style, category")
      .is("deleted_at", null)
      .eq("organization_id", orgId)
      .eq("status", "active")
      .or(productOrFilter)
      .limit(250);
    for (const p of matchingProducts || []) {
      const parts = {
        product_name: p.product_name,
        brand: p.brand || "",
        style: p.style || "",
        category: p.category || "",
      };
      if (matchesProductTokenBoundary(p, rawQuery)) {
        strictProductIds.push(p.id);
      }
      if (matchesProductSearchFields(parts, rawQuery)) {
        productIds.push(p.id);
      }
    }
    productIds = [...new Set([...strictProductIds, ...productIds])];
  }

  if (productIds.length === 0 && compactQuery.length >= 3) {
    const prefix = compactQuery.match(/^([a-z]+)\d/i)?.[1];
    if (prefix && prefix.length >= 2) {
      const { data: prefixProducts } = await supabase
        .from("products")
        .select("id, product_name, brand, style, category")
        .is("deleted_at", null)
        .eq("organization_id", orgId)
        .eq("status", "active")
        .ilike("product_name", `${prefix}%`)
        .limit(250);
      productIds = (prefixProducts || [])
        .filter((p) =>
          matchesCompactProductSearch(
            {
              product_name: p.product_name,
              brand: p.brand || "",
              style: p.style || "",
              category: p.category || "",
            },
            rawQuery,
          ),
        )
        .map((p) => p.id);
    }
  }

  const { data: barcodeVariants } = await barcodeVariantsPromise;

  let productVariants: any[] = [];
  if (productIds.length > 0) {
    const orderedIds = [
      ...strictProductIds,
      ...productIds.filter((id) => !strictProductIds.includes(id)),
    ];
    const chunkSize = 40;
    const fetchChunk = async (i: number) => {
      const chunk = orderedIds.slice(i, i + chunkSize);
      const { data } = await supabase
        .from("product_variants")
        .select(VARIANT_SEARCH_SELECT)
        .eq("active", true)
        .is("deleted_at", null)
        .eq("organization_id", orgId)
        .in("product_id", chunk)
        .order("stock_qty", { ascending: false })
        .limit(120);
      return data || [];
    };
    // Each chunk returns at most 120 rows, so the first two chunks are always
    // fetched before the 200-row stop can trigger. Fetch those two together;
    // later chunks stay one at a time. Same rows, same order, same query count.
    const firstTwo = await Promise.all(
      [0, chunkSize].filter((i) => i < orderedIds.length).map(fetchChunk),
    );
    for (const rows of firstTwo) productVariants.push(...rows);
    for (let i = chunkSize * 2; i < orderedIds.length && productVariants.length < 200; i += chunkSize) {
      productVariants.push(...(await fetchChunk(i)));
    }
  }

  if (productIds.length === 0) {
    const fuzzyOr = expandedTerms
      .map((term) => {
        const safe = term.replace(/[%_]/g, "");
        if (!safe) return [];
        return [`color.ilike.${pgFilterValue(`%${safe}%`)}`, `size.ilike.${pgFilterValue(`%${safe}%`)}`];
      })
      .flat()
      .join(",");
    if (fuzzyOr) {
      const { data: fuzzyVariants } = await supabase
        .from("product_variants")
        .select(VARIANT_SEARCH_SELECT)
        .eq("active", true)
        .is("deleted_at", null)
        .eq("organization_id", orgId)
        .or(fuzzyOr)
        .order("stock_qty", { ascending: false })
        .limit(50);
      productVariants = fuzzyVariants || [];
    }
  }

  const uniqueMap = new Map<string, any>();
  [...(barcodeVariants || []), ...productVariants].forEach((v) => uniqueMap.set(v.id, v));

  const mergedRows = Array.from(uniqueMap.values());
  const sizeGroupIds = [
    ...new Set(mergedRows.map((v) => v.products?.size_group_id).filter(Boolean)),
  ] as string[];

  let sizeGroupsMap: Record<string, { sizes: string[] }> = {};
  if (sizeGroupIds.length > 0) {
    const { data: sizeGroups } = await supabase
      .from("size_groups")
      .select("id, sizes")
      .in("id", sizeGroupIds);
    sizeGroups?.forEach((sg: { id: string; sizes: string[] | null }) => {
      sizeGroupsMap[sg.id] = { sizes: sg.sizes || [] };
    });
  }

  let results = attachSizeRangesToResults(mergedRows, sizeGroupsMap);

  if (searchTerms.length > 1) {
    results = results.filter((r) =>
      matchesProductSearchFields(
        {
          product_name: r.product_name,
          brand: r.brand,
          style: r.style,
          category: r.category,
          barcode: r.barcode,
          color: r.color,
          size: r.size,
        },
        rawQuery,
      ),
    );
  } else if (compactQuery.length >= 2) {
    const compactMatches = results.filter((r) =>
      matchesCompactProductSearch(
        {
          product_name: r.product_name,
          brand: r.brand,
          style: r.style,
          category: r.category,
          barcode: r.barcode,
          color: r.color,
          size: r.size,
        },
        rawQuery,
      ),
    );
    if (compactMatches.length > 0) {
      const compactIds = new Set(compactMatches.map((r) => r.id));
      const rest = results.filter((r) => !compactIds.has(r.id));
      results = [...compactMatches, ...rest];
    }
  }

  return [...results].sort((a, b) => {
    const scoreA = scoreProductSearchMatch(
      { product_name: a.product_name, brand: a.brand, style: a.style, category: a.category, barcode: a.barcode },
      rawQuery,
    );
    const scoreB = scoreProductSearchMatch(
      { product_name: b.product_name, brand: b.brand, style: b.style, category: b.category, barcode: b.barcode },
      rawQuery,
    );
    return scoreB - scoreA;
  });
}

type SizeGroupVariantRow = { product_id: string; size: string | null; stock_qty?: number | null; sale_price?: number | null };

/**
 * The size group each variant row belongs to: the product's own group, or the shop group its size
 * is in when the product holds sizes of more than one group (stockSearchGrouping.ts). A merged
 * article ("BINGO VELCRO" with kids 11X1 / 8X10 and adult 2X5 / 6X11 sizes) is split this way.
 */
export function variantSizeGroupResolver(
  rows: ReadonlyArray<SizeGroupVariantRow>,
  ownGroupByProduct: ReadonlyMap<string, string | null>,
  sizeGroups: ReadonlyArray<SizeGroupDef>,
): (row: { product_id: string; size: string | null }) => string | null {
  const sizesOf = new Map<string, string[]>();
  for (const r of rows) sizesOf.set(r.product_id, [...(sizesOf.get(r.product_id) ?? []), r.size ?? ""]);
  const splitOf = new Map<string, Map<string, string | null>>();
  return (row) => {
    const own = ownGroupByProduct.get(row.product_id) ?? null;
    let split = splitOf.get(row.product_id);
    if (!split) {
      split = splitSizesBySizeGroup(own, sizesOf.get(row.product_id) ?? [], sizeGroups);
      splitOf.set(row.product_id, split);
    }
    return split.get(groupSizeKey(row.size)) ?? own;
  };
}

/**
 * One search result per size group: each result keeps only the products and sizes of its group,
 * with its own total stock, size count and size range. Groups come in the order of the shop's
 * size list (smallest first size first); sizes with no group come last.
 */
export function splitSearchGroupBySizeGroup(
  group: SaleOrderProductSearchGroup,
  rows: ReadonlyArray<SizeGroupVariantRow>,
  ownGroupByProduct: ReadonlyMap<string, string | null>,
  sizeGroups: ReadonlyArray<SizeGroupDef>,
): SaleOrderProductSearchGroup[] {
  const mine = rows.filter((r) => group.productIds.includes(r.product_id));
  if (mine.length === 0) return [group];
  const groupOf = variantSizeGroupResolver(mine, ownGroupByProduct, sizeGroups);
  const byGroup = new Map<string, { id: string | null; rows: SizeGroupVariantRow[] }>();
  for (const r of mine) {
    const id = groupOf(r);
    const key = id ?? "";
    const entry = byGroup.get(key) ?? { id, rows: [] };
    entry.rows.push(r);
    byGroup.set(key, entry);
  }
  const defById = new Map(sizeGroups.map((g) => [g.id, g]));
  const out = Array.from(byGroup.values()).map(({ id, rows: groupRows }) => {
    const def = id ? defById.get(id) : undefined;
    const sizes = [...new Set(groupRows.map((r) => String(r.size ?? "").trim()).filter(Boolean))].sort(compareSizes);
    const productIds = group.productIds.filter((pid) => groupRows.some((r) => r.product_id === pid));
    const repVariant =
      group.variants.find((v) => productIds.includes(v.product_id) && groupOf(v) === id) ?? null;
    const priced = groupRows.find((r) => Number(r.sale_price) > 0);
    const representative = repVariant ?? {
      ...group.representative,
      product_id: productIds[0] ?? group.representative.product_id,
      sale_price: Number(priced?.sale_price) || group.representative.sale_price,
    };
    return {
      ...group,
      productIds,
      representative,
      variants: group.variants.filter((v) => productIds.includes(v.product_id) && groupOf(v) === id),
      totalStock: groupRows.reduce((sum, r) => sum + Number(r.stock_qty || 0), 0),
      sizeCount: sizes.length,
      size_range: sizes.length > 1 ? `${sizes[0]}-${sizes[sizes.length - 1]}` : sizes[0] ?? null,
      sizeGroupId: id,
      sizeGroupName: def?.group_name ?? null,
      firstSize: sizes[0] ?? "",
    };
  });
  return out
    .sort((a, b) => {
      if (!a.sizeGroupId !== !b.sizeGroupId) return a.sizeGroupId ? -1 : 1;
      return String(a.sizeGroupName ?? "").localeCompare(String(b.sizeGroupName ?? ""), undefined, { numeric: true });
    })
    .map(({ firstSize: _f, ...g }) => g);
}

/** Size group per product and the variant rows (size, stock, price) of these products. */
export async function fetchSizeGroupRowsForProducts(
  orgId: string,
  productIds: string[],
): Promise<{ rows: SizeGroupVariantRow[]; ownGroupByProduct: Map<string, string | null> }> {
  const ids = [...new Set(productIds)];
  const rows: SizeGroupVariantRow[] = [];
  const ownGroupByProduct = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const [{ data: products }, { data: variants }] = await Promise.all([
      supabase.from("products").select("id, size_group_id").eq("organization_id", orgId).in("id", chunk),
      supabase
        .from("product_variants")
        .select("product_id, size, stock_qty, sale_price")
        .eq("organization_id", orgId)
        .eq("active", true)
        .is("deleted_at", null)
        .in("product_id", chunk),
    ]);
    for (const p of products || []) ownGroupByProduct.set(p.id, p.size_group_id ?? null);
    for (const v of variants || []) rows.push(v as SizeGroupVariantRow);
  }
  return { rows, ownGroupByProduct };
}

/** Sale Order search split by size group (see splitSearchGroupBySizeGroup). */
export async function splitSaleOrderSearchGroupsBySizeGroup(
  orgId: string,
  groups: SaleOrderProductSearchGroup[],
  sizeGroups: ReadonlyArray<SizeGroupDef>,
): Promise<SaleOrderProductSearchGroup[]> {
  if (groups.length === 0) return groups;
  const { rows, ownGroupByProduct } = await fetchSizeGroupRowsForProducts(
    orgId,
    groups.flatMap((g) => g.productIds),
  );
  return groups.flatMap((g) => splitSearchGroupBySizeGroup(g, rows, ownGroupByProduct, sizeGroups));
}
