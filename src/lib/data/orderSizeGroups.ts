/**
 * Sizes of each product's size group (in their set order), for the sale order "Order Details"
 * print's size range ("6X10"). Products without a size group are left out. Size groups come from
 * the shop's cached list (src/lib/data/sizeGroups.ts).
 */
import type { QueryClient } from "@tanstack/react-query";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { getSizeGroupsByIds } from "@/lib/data/sizeGroups";

type Db = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

export async function fetchProductSizeGroups(
  db: Db,
  queryClient: QueryClient,
  orgId: string,
  productIds: readonly string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const products = await fetchInIdBatches<{ id: string; size_group_id: string | null }>(productIds, (batch) =>
    db.from("products").select("id, size_group_id").in("id", batch).order("id"),
  );
  const groupIds = [...new Set(products.map((p) => p.size_group_id).filter((v): v is string => !!v))];
  if (groupIds.length === 0) return out;
  const groups = await getSizeGroupsByIds(queryClient, orgId, groupIds);
  for (const p of products) {
    const g = p.size_group_id ? groups.get(p.size_group_id) : undefined;
    const sizes = Array.isArray(g?.sizes) ? g.sizes.map((s) => String(s ?? "").trim()).filter(Boolean) : [];
    if (sizes.length > 0) out.set(p.id, sizes);
  }
  return out;
}
