/**
 * Size Stock grid (SizeStockDialog: computer header, POS, Field Sales app): variant rows of the
 * picked article → one row per name + brand + colour with stock per size, sizes in garment order.
 */
import { sizeMatrixKey, sortSizes } from "@/utils/sizeSort";
import { isUsableImageUrl } from "@/lib/productImages";

export interface SizeWiseRow {
  productKey: string;
  productName: string;
  brand: string;
  color: string;
  sizeStocks: Record<string, number>;
  totalStock: number;
  /** Product photo (first one found for this name + brand + colour). */
  imageUrl?: string;
}

export type SizeStockGrid = {
  sizes: string[];
  rows: SizeWiseRow[];
  /** Where each size (variant id) is counted: row + size column (to show website-held pieces). */
  variantCells?: Record<string, { productKey: string; size: string }>;
};

export type SizeStockVariantRow = {
  id?: string | null;
  size: string | null;
  stock_qty: number | string | null;
  color: string | null;
  products: { product_name: string | null; brand: string | null; image_url?: string | null } | null;
};

/** Query-key head: a live-stock screen (liveStockRefresh.ts), reloaded when stock changes. */
export const SIZE_STOCK_GRID_QUERY_HEAD = "size-stock-grid";

/** While the grid is on screen it also reloads this often (Field Sales app has no live events). */
export const SIZE_STOCK_GRID_REFRESH_MS = 30_000;

export function buildSizeStockGrid(variants: readonly SizeStockVariantRow[]): SizeStockGrid {
  const productMap = new Map<string, SizeWiseRow>();
  const allSizes = new Set<string>();
  const variantCells: Record<string, { productKey: string; size: string }> = {};

  for (const variant of variants) {
    const product = variant.products;
    if (!product) continue;
    const variantColor = (variant.color || "").trim();
    // Merge duplicate product rows that share name + brand + colour so the same article never
    // renders as several rows.
    const productKey = `${(product.product_name || "").trim().toUpperCase()}|${(product.brand || "").trim().toUpperCase()}|${variantColor.toUpperCase()}`;
    const sizeKey = sizeMatrixKey(variant.size);
    if (!sizeKey) continue;
    allSizes.add(sizeKey);

    let row = productMap.get(productKey);
    if (!row) {
      row = {
        productKey,
        productName: product.product_name || "",
        brand: product.brand || "",
        color: variantColor,
        sizeStocks: {},
        totalStock: 0,
      };
      productMap.set(productKey, row);
    }
    if (!row.imageUrl && isUsableImageUrl(product.image_url)) row.imageUrl = product.image_url;
    if (variant.id) variantCells[variant.id] = { productKey, size: sizeKey };
    const qty = Number(variant.stock_qty) || 0;
    row.sizeStocks[sizeKey] = (row.sizeStocks[sizeKey] || 0) + qty;
    row.totalStock += qty;
  }

  return {
    sizes: sortSizes(Array.from(allSizes)),
    rows: Array.from(productMap.values()).sort((a, b) => {
      const nameCompare = a.productName.localeCompare(b.productName);
      if (nameCompare !== 0) return nameCompare;
      return a.color.localeCompare(b.color);
    }),
    variantCells,
  };
}

export type SizeStockHeld = {
  /** Pieces held per row (productKey) and size. */
  cells: Record<string, Record<string, number>>;
  rowTotals: Record<string, number>;
  sizeTotals: Record<string, number>;
  total: number;
};

/** Pieces held for open website orders, placed on the grid's rows and size columns. */
export function sizeStockHeld(
  grid: Pick<SizeStockGrid, "variantCells">,
  heldByVariant: Record<string, { qty: number }>,
): SizeStockHeld {
  const out: SizeStockHeld = { cells: {}, rowTotals: {}, sizeTotals: {}, total: 0 };
  for (const [variantId, cell] of Object.entries(grid.variantCells ?? {})) {
    const qty = heldByVariant[variantId]?.qty ?? 0;
    if (qty <= 0) continue;
    const row = (out.cells[cell.productKey] ??= {});
    row[cell.size] = (row[cell.size] ?? 0) + qty;
    out.rowTotals[cell.productKey] = (out.rowTotals[cell.productKey] ?? 0) + qty;
    out.sizeTotals[cell.size] = (out.sizeTotals[cell.size] ?? 0) + qty;
    out.total += qty;
  }
  return out;
}
