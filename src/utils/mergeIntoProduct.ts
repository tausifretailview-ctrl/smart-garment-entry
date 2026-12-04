/**
 * Product Dashboard → delete refused (the product has bills) → "Merge into another product"
 * (MergeIntoProductPicker): search and shape helpers.
 */
/** The product shape MergeProductsDialog shows. */
export type MergeProductInfo = {
  product_id: string;
  product_name: string;
  category: string;
  brand: string;
  style: string;
  color: string;
  total_stock: number;
  variants: Array<{ variant_id: string; size: string; color: string; barcode: string; stock_qty: number }>;
};

export type ProductSearchRow = {
  id: string;
  product_name: string | null;
  brand: string | null;
  category: string | null;
  style: string | null;
  color: string | null;
  product_variants?: Array<{
    id: string;
    size: string | null;
    color: string | null;
    barcode: string | null;
    stock_qty: number | string | null;
    deleted_at?: string | null;
  }> | null;
};

/** Typed text as an ilike "contains" pattern: `%`, `_` and `*` typed by the user stay literal. */
export function containsPattern(text: string): string {
  return `%${text.trim().replace(/[*]/g, "").replace(/[\\%_]/g, "\\$&")}%`;
}

/** A searched product → the merge dialog's shape (deleted sizes left out). */
export function toMergeProductInfo(row: ProductSearchRow): MergeProductInfo {
  const variants = (row.product_variants ?? [])
    .filter((v) => !v.deleted_at)
    .map((v) => ({
      variant_id: v.id,
      size: v.size || "",
      color: v.color || "",
      barcode: v.barcode || "",
      stock_qty: Number(v.stock_qty) || 0,
    }));
  return {
    product_id: row.id,
    product_name: row.product_name || "",
    category: row.category || "",
    brand: row.brand || "",
    style: row.style || "",
    color: row.color || "",
    total_stock: variants.reduce((sum, v) => sum + v.stock_qty, 0),
    variants,
  };
}
