import type { QueryClient } from "@tanstack/react-query";
import {
  fetchPurchaseVariantsByBarcode,
  searchPurchaseProducts,
  searchPurchaseVariants,
  type PurchaseProductMatch,
  type PurchaseVariantRow,
} from "@/lib/data/purchaseVariantLookups";
import { getSizeGroupsByIds } from "@/lib/data/sizeGroups";
import { isShortNumericProductCode } from "@/lib/data/orgGroupBarcodes";
import { normalizeProductSearchTerm } from "@/utils/productDashboardBarcodeSearch";
import { restrictProductsToExactNameMatches } from "@/utils/productSearch";
import { sortSearchResults } from "@/lib/utils";
import {
  groupPurchaseSearchByProductMaster,
  mergePurchaseSearchByName,
  type PurchaseSearchVariantLike,
} from "@/utils/purchaseProductSearchGroup";

/**
 * Purchase Order product search, done the same way as the Purchase Bill's toolbar search (Dec
 * 2026, Tausif: "Purchase orders search similar to purchase search as per organisation
 * setting"): name / brand / style / category, exact product code first, short codes read
 * exactly, one row per article with colours and size group, and Settings → Purchase "search
 * shows product name only" / "Show MRP" decide how rows are merged.
 */
export type PurchaseOrderSearchRow = PurchaseSearchVariantLike & {
  category: string;
  gst_per: number;
  hsn_code: string;
  stock_qty?: number | null;
};

/** One size row from the database in the shape the grouping and the order lines use. */
export function purchaseOrderRowFromVariant(
  v: PurchaseVariantRow,
  sizeGroups: Record<string, { group_name: string; sizes: string[] }> = {},
): PurchaseOrderSearchRow {
  const p = v.products || {};
  const sizeGroupId = p.size_group_id || null;
  const sg = sizeGroupId ? sizeGroups[sizeGroupId] : null;
  const sizes = sg && Array.isArray(sg.sizes) ? sg.sizes : [];
  return {
    id: v.id,
    product_id: p.id || v.product_id || "",
    size: v.size || "",
    pur_price: Number(v.pur_price) || Number(p.default_pur_price) || 0,
    sale_price: Number(v.sale_price) || 0,
    mrp: Number(v.mrp) || 0,
    barcode: v.barcode || "",
    product_name: p.product_name || "",
    brand: p.brand || "",
    category: p.category || "",
    color: v.color || p.color || "",
    style: p.style || "",
    gst_per: Number(p.purchase_gst_percent ?? p.gst_per ?? 0) || 0,
    hsn_code: p.hsn_code || "",
    size_range: sizes.length > 1 ? `${sizes[0]}-${sizes[sizes.length - 1]}` : sizes[0] || null,
    size_group_id: sizeGroupId,
    size_group_name: sg?.group_name || null,
    created_at: v.created_at ?? null,
    last_purchase_date: v.last_purchase_date ?? null,
    stock_qty: v.stock_qty ?? null,
  };
}

export type PurchaseOrderSearchResult = {
  /** Sorted size rows (an exact barcode scan picks from these). */
  rows: PurchaseOrderSearchRow[];
  /** Rows for the list: one per article (per MRP / rate tier), as on the Purchase Bill. */
  grouped: PurchaseOrderSearchRow[];
};

export async function searchPurchaseOrderProducts(
  queryClient: QueryClient,
  orgId: string,
  query: string,
  opts: { searchNameOnly: boolean; showMrp: boolean; isAborted?: () => boolean },
): Promise<PurchaseOrderSearchResult | null> {
  const aborted = () => opts.isAborted?.() === true;
  const matching = await searchPurchaseProducts(orgId, query, { includeCategory: true }).catch(
    () => [] as PurchaseProductMatch[],
  );
  if (aborted()) return null;
  // Whole product name / code typed (PUG193) → only those products, not PUG165 …
  const exactName = restrictProductsToExactNameMatches(matching, query);
  const scoped = exactName ?? matching;
  const productIds = scoped.map((p) => p.id);

  let data = await searchPurchaseVariants(orgId, { query, productIds, exactNameMatch: !!exactName, limit: 300 });
  if (aborted()) return null;

  // Short product code (111): read it exactly and put it first, before 1110, 2111 …
  let exactCodeIds = new Set<string>();
  const shortCode = normalizeProductSearchTerm(query);
  if (isShortNumericProductCode(shortCode)) {
    const exactRows = await fetchPurchaseVariantsByBarcode(orgId, shortCode).catch(() => [] as PurchaseVariantRow[]);
    if (aborted()) return null;
    if (exactRows.length > 0) {
      exactCodeIds = new Set(exactRows.map((r) => String(r.id)));
      data = [...exactRows, ...data.filter((r) => !exactCodeIds.has(String(r.id)))];
    }
  }

  const groupIds = [...new Set(data.map((v) => v.products?.size_group_id).filter(Boolean) as string[])];
  const groupsMap: Record<string, { group_name: string; sizes: string[] }> = {};
  if (groupIds.length > 0) {
    const groups = await getSizeGroupsByIds(queryClient, orgId, groupIds);
    if (aborted()) return null;
    for (const [id, g] of groups) {
      groupsMap[id] = { group_name: String((g as { group_name?: string }).group_name || ""), sizes: ((g as { sizes?: string[] }).sizes || []) as string[] };
    }
  }

  const sorted = sortSearchResults(
    data.map((v) => purchaseOrderRowFromVariant(v, groupsMap)),
    query,
    { barcode: "barcode", style: "style", productName: "product_name" },
  );
  const rows =
    exactCodeIds.size > 0
      ? [...sorted.filter((r) => exactCodeIds.has(r.id)), ...sorted.filter((r) => !exactCodeIds.has(r.id))]
      : sorted;
  const grouped = opts.searchNameOnly
    ? mergePurchaseSearchByName(groupPurchaseSearchByProductMaster(rows, { showMrp: true }))
    : groupPurchaseSearchByProductMaster(rows, { showMrp: opts.showMrp });
  return { rows, grouped };
}
