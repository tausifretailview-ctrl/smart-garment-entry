import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { supabase } from "@/integrations/supabase/client";
import {
  aggregateArticleStock,
  articleCodeKey,
  articleSizeStockList,
} from "@/utils/sizeWiseStockLookup";

export type ArticleProductMeta = {
  product_name: string;
  brand: string;
  style: string;
};

/**
 * Same family on-hand map as Sale Order → Print Available Stock / Convert.
 * Article code + brand + colour; sibling product rows merged.
 */
export async function fetchArticleSizeStockForProductIds(
  organizationId: string,
  productIds: string[],
): Promise<{
  productMeta: Map<string, ArticleProductMeta>;
  sizeWiseByGroup: Map<string, Map<string, number>>;
}> {
  const productMeta = new Map<string, ArticleProductMeta>();
  const empty = { productMeta, sizeWiseByGroup: new Map<string, Map<string, number>>() };
  const ids = [...new Set(productIds.filter(Boolean))];
  if (!organizationId || ids.length === 0) return empty;

  // Every read goes past the server's 1,000-row limit (KS FOOTWEAR SO/26-27/2299: 1,440 size rows).
  type ProductRow = { id: string; product_name: string | null; brand: string | null; style: string | null };
  const baseProducts = await fetchInIdBatches<ProductRow>(ids, (batch) =>
    supabase.from("products").select("id, product_name, brand, style").in("id", batch).order("id"),
  );

  for (const p of baseProducts) {
    productMeta.set(p.id, {
      product_name: p.product_name || "",
      brand: p.brand || "",
      style: p.style || "",
    });
  }

  const names = [...new Set(baseProducts.map((p) => p.product_name).filter(Boolean))] as string[];
  const familyKey = (p: { product_name?: string | null; brand?: string | null }) =>
    `${articleCodeKey(p.product_name)}|${(p.brand || "").trim().toUpperCase()}`;
  const orderedFamilies = new Set(baseProducts.map(familyKey));

  let expandedIds = ids;
  const codes = [...new Set(names.map((n) => articleCodeKey(n)).filter(Boolean))];
  if (codes.length > 0) {
    // Codes in groups so a long order does not make one over-long request URL.
    const sameName: ProductRow[] = [];
    for (let i = 0; i < codes.length; i += 40) {
      const codeBatch = codes.slice(i, i + 40);
      sameName.push(
        ...(await fetchAllRows<ProductRow>(() =>
          supabase
            .from("products")
            .select("id, product_name, brand, style")
            .eq("organization_id", organizationId)
            .is("deleted_at", null)
            .or(codeBatch.map((c) => `product_name.ilike.${pgFilterValue(`${c}%`)}`).join(","))
            .order("id"),
        )),
      );
    }
    const siblingsOfFamily = sameName.filter((p) => orderedFamilies.has(familyKey(p)));
    for (const p of siblingsOfFamily) {
      productMeta.set(p.id, {
        product_name: p.product_name || "",
        brand: p.brand || "",
        style: p.style || "",
      });
    }
    expandedIds = [...new Set([...ids, ...siblingsOfFamily.map((p) => p.id)])];
  }

  const siblings = await fetchInIdBatches<{ product_id: string; color: string | null; size: string | null; stock_qty: number | null }>(
    expandedIds,
    (batch) =>
      supabase
        .from("product_variants")
        .select("id, product_id, color, size, stock_qty")
        .eq("organization_id", organizationId)
        .in("product_id", batch)
        .is("deleted_at", null)
        .eq("active", true)
        .order("id"),
  );

  const sizeWiseByGroup = aggregateArticleStock(
    siblings.map((v) => {
      const meta = productMeta.get(v.product_id);
      return {
        product_name: meta?.product_name,
        brand: meta?.brand,
        color: v.color,
        style: meta?.style,
        size: v.size,
        stock_qty: v.stock_qty,
      };
    }),
  );

  return { productMeta, sizeWiseByGroup };
}

export function sizeStockForLine(
  sizeWiseByGroup: Map<string, Map<string, number>>,
  productName?: string | null,
  brand?: string | null,
  color?: string | null,
): { size: string; qty: number }[] {
  return articleSizeStockList(sizeWiseByGroup, productName, brand, color);
}
