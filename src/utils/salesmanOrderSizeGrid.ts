import {
  mergeSizeColorVariantsForGrid,
  priceLotKey,
  sizeColorKey,
  sizeLotQtyKey,
  type MergedSizeGridVariant,
  type SizeGridProductInfo,
  type SizeGridVariantSource,
} from "@/utils/mergeSizeColorVariantsForGrid";

/**
 * Salesman order size grid. Same size+colour from several barcodes or stock
 * rows at one price is one box, with stock added together. A size at another
 * sale price (another price lot of the article) is its own box, so it books at
 * its own price; the size sheet shows each price as its own section.
 */
export function variantsForSalesmanSizeGrid(
  variants: SizeGridVariantSource[],
  options?: {
    cartQtyByVariant?: Map<string, number>;
    products?: SizeGridProductInfo[];
    defaultColor?: string;
  },
): MergedSizeGridVariant[] {
  return mergeSizeColorVariantsForGrid(variants, { ...options, splitByPrice: true });
}

/** How many size boxes the grid will show, not how many stock rows exist. */
export function salesmanSizeBoxCount(variants: SizeGridVariantSource[]): number {
  return variantsForSalesmanSizeGrid(variants).length;
}

type SheetCell = { id: string; size: string; color?: string | null; sale_price?: number | null };

/** Where an order quantity sits in the size sheet: its colour and the box (variant id). */
export type SizeSheetSlot = { color: string; id: string };

export type SizeSheetPrefillStep =
  | { kind: "fill"; key: string; color: string; id: string; qty: number }
  | { kind: "move"; key: string; color: string; id: string; fromColor: string; fromId: string };

/**
 * Editing a product already on the order: which size box gets each quantity
 * (keyed by `sizeLotQtyKey`: size + colour + price). The boxes arrive in two steps (the
 * order lines first, then the full grid, whose boxes can carry another stock row's id), so a
 * quantity placed earlier moves to the new box instead of being left on a box that is gone.
 * A price no box has any more (the price changed since) goes to that size + colour at another
 * price.
 */
export function sizeSheetPrefill(
  cells: readonly SheetCell[],
  initialQty: Record<string, number>,
  placed: ReadonlyMap<string, SizeSheetSlot>,
): SizeSheetPrefillStep[] {
  const ids = new Set(cells.map((c) => c.id));
  const byKey = new Map<string, SheetCell>();
  const byBase = new Map<string, SheetCell[]>();
  for (const c of cells) {
    const key = sizeLotQtyKey(c.size, c.color || "", c.sale_price);
    if (!byKey.has(key)) byKey.set(key, c);
    const base = sizeColorKey(c.size, c.color || "");
    byBase.set(base, [...(byBase.get(base) || []), c]);
  }
  const steps: SizeSheetPrefillStep[] = [];
  for (const [key, rawQty] of Object.entries(initialQty)) {
    const qty = Number(rawQty) || 0;
    if (qty <= 0) continue;
    const at = key.lastIndexOf("@");
    const base = at >= 0 ? key.slice(0, at) : key;
    const target =
      byKey.get(key) ??
      (byBase.get(base) || []).find((c) => !(sizeLotQtyKey(c.size, c.color || "", c.sale_price) in initialQty)) ??
      (byBase.get(base) || [])[0];
    if (!target) continue;
    const color = target.color || "";
    const prev = placed.get(key);
    if (!prev) steps.push({ kind: "fill", key, color, id: target.id, qty });
    else if (prev.id !== target.id && !ids.has(prev.id)) {
      steps.push({ kind: "move", key, color, id: target.id, fromColor: prev.color, fromId: prev.id });
    }
  }
  return steps;
}

export type SizeSheetSection<T> = {
  /** Price lot (`priceLotKey`). */
  key: string;
  price: number;
  /** One MRP for the whole lot, else null. */
  mrp: number | null;
  /** One size group for the whole lot, else null. */
  sizeGroupId: string | null;
  cells: T[];
};

/** One colour's size boxes split into price lots, cheapest first (cells keep their order). */
export function sizeSheetSections<T extends { sale_price?: number | null; mrp?: number | null; size_group_id?: string | null }>(
  cells: readonly T[],
): SizeSheetSection<T>[] {
  const lots = new Map<string, T[]>();
  for (const c of cells) {
    const key = priceLotKey(c.sale_price);
    lots.set(key, [...(lots.get(key) || []), c]);
  }
  return Array.from(lots.entries())
    .map(([key, list]) => {
      const mrps = new Set(list.map((c) => Number(c.mrp) || 0));
      const groups = new Set(list.map((c) => c.size_group_id || null));
      const group = groups.size === 1 ? [...groups][0] : null;
      return {
        key,
        price: Number(key),
        mrp: mrps.size === 1 ? [...mrps][0] || null : null,
        sizeGroupId: group,
        cells: list,
      };
    })
    .sort((a, b) => a.price - b.price);
}

/** "Sizes 5–11" / "Size 2". */
export function sizeRangeLabel(sizes: readonly string[]): string {
  if (sizes.length === 0) return "";
  if (sizes.length === 1) return `Size ${sizes[0]}`;
  return `Sizes ${sizes[0]}–${sizes[sizes.length - 1]}`;
}
