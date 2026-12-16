import { supabase } from "@/integrations/supabase/client";

/**
 * Renaming a product changes the name on every barcode of it — POS, stock, reports —
 * while purchase bills already saved keep the old name. Staff have renamed a product
 * (e.g. "S .P PREMIUM" → "CHOUDHARY C T C") when they meant to enter a different item,
 * so ask first whenever the product already has barcodes in stock or purchase lines.
 */
export interface ProductRenameImpact {
  barcodes: number;
  stock: number;
  purchaseLines: number;
}

export async function fetchProductRenameImpact(
  organizationId: string,
  productId: string,
): Promise<ProductRenameImpact> {
  const [variantsRes, purchaseRes] = await Promise.all([
    supabase
      .from("product_variants")
      .select("stock_qty")
      .eq("organization_id", organizationId)
      .eq("product_id", productId)
      .is("deleted_at", null),
    supabase
      .from("purchase_items")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId),
  ]);
  const rows = (variantsRes.data || []) as { stock_qty: number | null }[];
  return {
    barcodes: rows.length,
    stock: rows.reduce((sum, r) => sum + (Number(r.stock_qty) || 0), 0),
    purchaseLines: purchaseRes.count || 0,
  };
}

export function productRenameNeedsConfirm(impact: ProductRenameImpact): boolean {
  return impact.stock !== 0 || impact.purchaseLines > 0;
}

export function productRenameWarningText(
  oldName: string,
  newName: string,
  impact: ProductRenameImpact,
): string {
  const parts: string[] = [];
  if (impact.barcodes > 0) parts.push(`${impact.barcodes} barcode${impact.barcodes === 1 ? "" : "s"}`);
  if (impact.stock !== 0) parts.push(`${impact.stock} in stock`);
  if (impact.purchaseLines > 0) {
    parts.push(`${impact.purchaseLines} purchase line${impact.purchaseLines === 1 ? "" : "s"}`);
  }
  return [
    `Rename "${oldName.trim()}" to "${newName.trim()}"?`,
    "",
    `This product has ${parts.join(", ")}.`,
    "All its barcodes will show the NEW name in POS, stock and reports. Purchase bills already saved keep the old name.",
    "",
    "If this is a different item, press Cancel and use Add New Product instead.",
  ].join("\n");
}

/** Returns true when it is fine to save the new name. Fails open if the check itself errors. */
export async function confirmProductRename(
  organizationId: string,
  productId: string,
  oldName: string,
  newName: string,
): Promise<boolean> {
  let impact: ProductRenameImpact;
  try {
    impact = await fetchProductRenameImpact(organizationId, productId);
  } catch {
    return true;
  }
  if (!productRenameNeedsConfirm(impact)) return true;
  return window.confirm(productRenameWarningText(oldName, newName, impact));
}
