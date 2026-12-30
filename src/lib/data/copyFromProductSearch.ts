import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { getSizeGroupsByIds } from "@/lib/data/sizeGroups";
import {
  searchPurchaseProducts,
  searchPurchaseVariants,
  type PurchaseProductMatch,
  type PurchaseVariantRow,
} from "@/lib/data/purchaseVariantLookups";
import { sortSearchResults } from "@/lib/utils";
import { restrictProductsToExactNameMatches } from "@/utils/productSearch";
import {
  groupPurchaseSearchByProductMaster,
  mergePurchaseSearchByName,
  type PurchaseSearchVariantLike,
} from "@/utils/purchaseProductSearchGroup";

/**
 * Add New Product → "Copy from" search, the same way the Purchase Bill product search works
 * (Tausif, 29 Dec 2026): name / brand / style / category / barcode, a whole name typed shows only
 * that product, one row per article (per MRP with "search shows product name only"), with
 * brand, colours, size group, MRP / Buy / Sale. Picking a row copies that product into the form
 * as a new entry; the original product is never changed.
 */
export type CopyFromSearchRow = PurchaseSearchVariantLike & { product_id: string };

export async function searchCopyFromProducts(
  queryClient: QueryClient,
  orgId: string,
  rawQuery: string,
  opts: { nameOnly: boolean; showMrp: boolean },
): Promise<CopyFromSearchRow[]> {
  const query = rawQuery.trim();
  if (!query) return [];

  const matchingProducts = await searchPurchaseProducts(orgId, query, { includeCategory: true }).catch(
    () => [] as PurchaseProductMatch[],
  );
  const exactNameProducts = restrictProductsToExactNameMatches(matchingProducts, query);
  const scopedProducts = exactNameProducts ?? matchingProducts;
  const productIds = scopedProducts.map((p) => p.id);

  const data: PurchaseVariantRow[] = await searchPurchaseVariants(orgId, {
    query,
    productIds,
    exactNameMatch: !!exactNameProducts,
    limit: 300,
  });

  const sizeGroupIds = [
    ...new Set(
      [
        ...scopedProducts.map((p) => p.size_group_id),
        ...data.map((v: { products?: { size_group_id?: string | null } }) => v.products?.size_group_id),
      ].filter(Boolean) as string[],
    ),
  ];
  const sizeGroups = sizeGroupIds.length > 0 ? await getSizeGroupsByIds(queryClient, orgId, sizeGroupIds) : new Map();

  const rows: CopyFromSearchRow[] = data.map((v: PurchaseVariantRow) => {
    const sizeGroupId: string | null = v.products?.size_group_id ?? null;
    const sg = sizeGroupId ? sizeGroups.get(sizeGroupId) : undefined;
    const sizes: string[] = Array.isArray(sg?.sizes) ? (sg?.sizes as string[]) : [];
    const sizeRange = sizes.length > 1 ? `${sizes[0]}-${sizes[sizes.length - 1]}` : sizes[0] || null;
    return {
      id: v.id,
      product_id: v.products?.id || v.product_id || "",
      size: v.size || "",
      pur_price: Number(v.pur_price) || 0,
      sale_price: Number(v.sale_price) || 0,
      mrp: Number(v.mrp) || 0,
      barcode: v.barcode || "",
      product_name: v.products?.product_name || "",
      brand: v.products?.brand || "",
      category: v.products?.category || "",
      color: v.color || v.products?.color || "",
      style: v.products?.style || "",
      size_range: sizeRange,
      size_group_id: sizeGroupId,
      size_group_name: sg?.group_name || null,
      created_at: v.created_at ?? null,
      last_purchase_date: v.last_purchase_date ?? null,
    };
  });

  const sorted = sortSearchResults(rows, query, {
    barcode: "barcode",
    style: "style",
    productName: "product_name",
  });

  const grouped = opts.nameOnly
    ? mergePurchaseSearchByName(groupPurchaseSearchByProductMaster(sorted, { showMrp: true }))
    : groupPurchaseSearchByProductMaster(sorted, { showMrp: opts.showMrp });
  if (grouped.length > 0) return grouped;

  // Products with no sizes yet (master only) never show in the size search: list them by name.
  return searchProductMastersOnly(orgId, query);
}

async function searchProductMastersOnly(orgId: string, query: string): Promise<CopyFromSearchRow[]> {
  const esc = query.replace(/[%_,]/g, "");
  if (!esc) return [];
  const like = pgFilterValue(`%${esc}%`);
  const { data, error } = await supabase
    .from("products")
    .select("id, product_name, brand, category, style, default_pur_price, default_sale_price, size_group_id, size_groups(group_name)")
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .or(`product_name.ilike.${like},brand.ilike.${like},category.ilike.${like},style.ilike.${like}`)
    .limit(20);
  if (error || !data) return [];
  const rows = (data as Array<Record<string, unknown> & { size_groups?: { group_name?: string } | null }>).map(
    (p) => ({
      id: String(p.id),
      product_id: String(p.id),
      product_name: String(p.product_name ?? ""),
      brand: String(p.brand ?? ""),
      category: String(p.category ?? ""),
      style: String(p.style ?? ""),
      color: "",
      size: "",
      barcode: "",
      pur_price: Number(p.default_pur_price) || 0,
      sale_price: Number(p.default_sale_price) || 0,
      mrp: 0,
      size_group_id: (p.size_group_id as string | null) ?? null,
      size_group_name: p.size_groups?.group_name ?? null,
    }),
  );
  return sortSearchResults(rows, query, { barcode: "barcode", style: "style", productName: "product_name" });
}
