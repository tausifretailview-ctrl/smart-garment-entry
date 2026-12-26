import type { MergedSizeGridVariant } from "@/utils/mergeSizeColorVariantsForGrid";
import { missingSizeCells, type MissingSizeCell } from "@/utils/salesmanOrderSizeGrid";
import { compareSizes } from "@/utils/sizeSort";

/**
 * Sale Bill size window: sizes of the product's size group that have no size line (an Excel import
 * of only the sizes in stock, e.g. 6, 7, 10 of a 6-10 article) still show, as a 0-stock box that
 * cannot be billed (DEEJAY & SONS, 26 Dec 2026: "missing size 8, 9 stock is 0"). Same rule as the
 * Field Sales size sheet (missingSizeCells): with a size group, only that group's sizes; without
 * one, the sizes the article's other colours have.
 */
export function withMissingGroupSizes(
  cells: readonly MergedSizeGridVariant[],
  options: {
    /** Product used for a cell that carries no product id (single product window). */
    fallbackProductId?: string;
    groupOfProduct: (productId: string) => string | null | undefined;
    groupSizes: (sizeGroupId: string) => readonly string[] | null | undefined;
    brandOf?: (productId: string) => string | null | undefined;
  },
): Array<MergedSizeGridVariant | MissingSizeCell> {
  const withGroup = cells.map((c) => {
    const productId = c.product_id || options.fallbackProductId;
    return {
      ...c,
      product_id: productId,
      size_group_id: c.size_group_id ?? (productId ? options.groupOfProduct(productId) ?? null : null),
    };
  });
  const missing = missingSizeCells(withGroup, {
    groupSizes: options.groupSizes,
    brandOf: options.brandOf,
  });
  if (missing.length === 0) return [...cells];
  return [...withGroup, ...missing].sort(
    (a, b) => (a.color || "").localeCompare(b.color || "") || compareSizes(a.size, b.size),
  );
}

/** A box for a size that has no size line yet: shown with 0 stock, never billed. */
export const isMissingSizeBox = (v: unknown): boolean =>
  !!v && typeof v === "object" && (v as { missingSize?: unknown }).missingSize === true;
