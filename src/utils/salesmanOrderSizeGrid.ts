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
  /** Size group + price lot (`priceLotKey`) + MRP. */
  key: string;
  price: number;
  /** One MRP for the whole section, else null. */
  mrp: number | null;
  /** The section's size group (null: no size group). */
  sizeGroupId: string | null;
  cells: T[];
};

function smallestSize(cells: ReadonlyArray<{ size?: string | null }>): number {
  let min = Number.POSITIVE_INFINITY;
  for (const c of cells) {
    const n = parseFloat(String(c.size ?? ""));
    if (Number.isFinite(n) && n < min) min = n;
  }
  return min;
}

/**
 * One colour's size boxes split into sections, cheapest first (cells keep their order). A
 * section is one size group at one sale price and MRP (Dec 2026: an article of several size
 * groups and MRPs is one search result in Field Sales; the sheet shows each group and MRP).
 * Same price: the section with the smaller sizes first.
 */
export function sizeSheetSections<
  T extends { size?: string | null; sale_price?: number | null; mrp?: number | null; size_group_id?: string | null },
>(cells: readonly T[]): SizeSheetSection<T>[] {
  const lots = new Map<string, T[]>();
  for (const c of cells) {
    const key = `${c.size_group_id || ""}|${priceLotKey(c.sale_price)}|${priceLotKey(c.mrp)}`;
    lots.set(key, [...(lots.get(key) || []), c]);
  }
  return Array.from(lots.entries())
    .map(([key, list]) => {
      const mrp = Number(list[0].mrp) || 0;
      return {
        key,
        price: Number(priceLotKey(list[0].sale_price)),
        mrp: mrp || null,
        sizeGroupId: list[0].size_group_id || null,
        cells: list,
        first: smallestSize(list),
      };
    })
    .sort((a, b) => a.price - b.price || a.first - b.first || (a.mrp ?? 0) - (b.mrp ?? 0))
    .map(({ first: _first, ...section }) => section);
}

/** "Sizes 5–11" / "Size 2". */
export function sizeRangeLabel(sizes: readonly string[]): string {
  if (sizes.length === 0) return "";
  if (sizes.length === 1) return `Size ${sizes[0]}`;
  return `Sizes ${sizes[0]}–${sizes[sizes.length - 1]}`;
}

/**
 * Settings → Field Sales "Size sheet by size group only (no MRP / rate)": one section per size
 * group, and one box per size in it. The price lots of a size become one box (stock added up);
 * the quantity typed there is shared out over the lots by `shareBoxQty`.
 */
export type SizeGroupSheetBox<T> = { key: string; size: string; lots: T[] };
export type SizeGroupSheetSection<T> = { key: string; sizeGroupId: string | null; boxes: SizeGroupSheetBox<T>[] };

export function sizeGroupSheetSections<
  T extends { size?: string | null; sale_price?: number | null; size_group_id?: string | null },
>(sections: ReadonlyArray<{ sizeGroupId: string | null; cells: readonly T[] }>): SizeGroupSheetSection<T>[] {
  const byGroup = new Map<string, { sizeGroupId: string | null; cells: T[] }>();
  for (const section of sections) {
    const key = section.sizeGroupId || "";
    const entry = byGroup.get(key) ?? { sizeGroupId: section.sizeGroupId || null, cells: [] };
    entry.cells.push(...section.cells);
    byGroup.set(key, entry);
  }
  return Array.from(byGroup.entries()).map(([key, { sizeGroupId, cells }]) => {
    const boxes = new Map<string, SizeGroupSheetBox<T>>();
    for (const c of cells) {
      const size = String(c.size ?? "").trim();
      const boxKey = size.toLowerCase();
      const box = boxes.get(boxKey) ?? { key: `${key}|${boxKey}`, size, lots: [] };
      box.lots.push(c);
      boxes.set(boxKey, box);
    }
    // Cheapest lot first inside a box; boxes keep the order of their first cell.
    for (const box of boxes.values()) {
      box.lots.sort((a, b) => (Number(a.sale_price) || 0) - (Number(b.sale_price) || 0));
    }
    return { key: `sg:${key}`, sizeGroupId, boxes: Array.from(boxes.values()) };
  });
}

/**
 * A box's quantity over its price lots: each lot up to its stock (cheapest lot first), and what is
 * left over on the first lot. One lot: all of it.
 */
export function shareBoxQty<T extends { id: string; stock_qty?: number | null }>(
  lots: readonly T[],
  total: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const lot of lots) out[lot.id] = 0;
  if (lots.length === 0) return out;
  let left = Math.max(0, Math.floor(Number(total) || 0));
  for (const lot of lots) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, Math.floor(Number(lot.stock_qty) || 0)));
    out[lot.id] += take;
    left -= take;
  }
  if (left > 0) out[lots[0].id] += left;
  return out;
}

/** Settings → Field Sales: size sheet by size group only, no MRP or sale rate (off by default). */
export const FIELD_SALES_SIZE_SHEET_BY_GROUP_SETTING = "field_sales_size_sheet_by_group" as const;

export function readFieldSalesSizeSheetByGroup(saleSettings: Record<string, unknown> | null | undefined): boolean {
  return saleSettings?.[FIELD_SALES_SIZE_SHEET_BY_GROUP_SETTING] === true;
}
