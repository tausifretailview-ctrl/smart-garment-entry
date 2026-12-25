import { isMissingRpcFunctionError } from "@/utils/fetchAllRows";

type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

let rpcMissing = false;

/** Test hook: forget a previous "SQL 221 not run" answer. */
export function resetRecycleUnsavedPurchaseProductsProbe(): void {
  rpcMissing = false;
}

/** Unique, non-empty product ids. */
export function uniqueProductIds(ids: Iterable<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    const trimmed = String(id || "").trim();
    if (trimmed) out.add(trimmed);
  }
  return [...out];
}

/**
 * Purchase Entry + Add New Product saves the product master at once. When that product never ends
 * up on a saved bill (line removed, bill discarded, saved line deleted while editing) it stayed at
 * 0 stock, and the next purchase made a second product of the same name (25 Dec 2026).
 *
 * SQL 221 recycle_unsaved_purchase_products moves such a product to the Recycle Bin only when it was
 * made in Purchase Entry, has 0 stock, no live purchase line and no other history. Any product id may
 * be passed: the database keeps everything else. Never throws; returns how many were recycled.
 */
export async function recycleUnsavedPurchaseProducts(
  client: RpcClient,
  organizationId: string | null | undefined,
  productIds: Iterable<string | null | undefined>,
): Promise<number> {
  const ids = uniqueProductIds(productIds);
  if (!organizationId || ids.length === 0 || rpcMissing) return 0;
  try {
    const { data, error } = await client.rpc("recycle_unsaved_purchase_products", {
      p_organization_id: organizationId,
      p_product_ids: ids,
    });
    if (error) {
      if (isMissingRpcFunctionError(error)) rpcMissing = true;
      else console.warn("[recycleUnsavedPurchaseProducts]", error.message || error);
      return 0;
    }
    const n = Number(data);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
  } catch (err) {
    console.warn("[recycleUnsavedPurchaseProducts]", err);
    return 0;
  }
}
