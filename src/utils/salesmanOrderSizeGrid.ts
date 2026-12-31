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

/**
 * Settings → Field Sales: one search result per product name AND brand (G&D SPUNK and WELCOME
 * SPUNK as two rows). Off by default: one row per name with every brand in it.
 */
export const FIELD_SALES_SEARCH_BY_BRAND_SETTING = "field_sales_search_by_brand" as const;

export function readFieldSalesSearchByBrand(saleSettings: Record<string, unknown> | null | undefined): boolean {
  return saleSettings?.[FIELD_SALES_SEARCH_BY_BRAND_SETTING] === true;
}

/**
 * Settings → Field Sales: show the MRP (or lowest–highest MRP) on each New Order search result.
 * Off by default: the search list shows no price.
 */
export const FIELD_SALES_SEARCH_SHOW_MRP_SETTING = "field_sales_search_show_mrp" as const;

export function readFieldSalesSearchShowMrp(saleSettings: Record<string, unknown> | null | undefined): boolean {
  return saleSettings?.[FIELD_SALES_SEARCH_SHOW_MRP_SETTING] === true;
}

/** "MRP ₹1,299" or "MRP ₹999–1,299" for a search result's sizes; null when none has an MRP. */
export function fieldSalesMrpLabel(variants: ReadonlyArray<{ mrp?: number | null }>): string | null {
  const mrps = variants.map((v) => Number(v.mrp) || 0).filter((m) => m > 0);
  if (mrps.length === 0) return null;
  const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const lo = Math.min(...mrps);
  const hi = Math.max(...mrps);
  return lo === hi ? `MRP ₹${fmt(lo)}` : `MRP ₹${fmt(lo)}–${fmt(hi)}`;
}

export function readFieldSalesSizeSheetByGroup(saleSettings: Record<string, unknown> | null | undefined): boolean {
  return saleSettings?.[FIELD_SALES_SIZE_SHEET_BY_GROUP_SETTING] === true;
}

/** A size box for a size the colour has no size line for (never imported): booked as a custom size. */
export type MissingSizeCell = MergedSizeGridVariant & { isCustomSize: true; missingSize: true };

const sizeTextKey = (size: unknown) => String(size ?? "").trim().toLowerCase();

/** Size text that is not a size ("None" / "null" from an Excel import): never offered as a box. */
const NOT_A_SIZE = new Set(["", "none", "null", "undefined", "na", "n/a", "nil", "-", "--", "0"]);
export const isRealSizeText = (size: unknown) => !NOT_A_SIZE.has(sizeTextKey(size));

/**
 * Field Sales size sheet: the sizes a colour has no size line for. A shop's Excel import may add
 * only the sizes in stock, so a size never imported has no line and no box (a size sold down to 0
 * keeps its line and shows "No stock"). Each colour also gets the sizes of its size group and the
 * sizes the article's other colours have (1154 BLACK 6, 7, 8 gets 9, 10 from BROWN 6-10, though
 * 1154 has no size group).
 *
 * Colours are compared within one brand and one size group only, so a kids colour (2X5) never
 * gets the gents sizes of another brand with the same name. A missing size takes the price lot of
 * the colour that has the most sizes in that group (the dearer one on a tie), and has no stock.
 */
export function missingSizeCells(
  cells: readonly MergedSizeGridVariant[],
  options: {
    /** Sizes of a size group, in its order. */
    groupSizes?: (sizeGroupId: string) => readonly string[] | null | undefined;
    /** Brand of a cell's product (cells of two brands are never compared). */
    brandOf?: (productId: string) => string | null | undefined;
  } = {},
): MissingSizeCell[] {
  const brandKey = (c: MergedSizeGridVariant) =>
    String((c.product_id && options.brandOf?.(c.product_id)) ?? "").trim().toUpperCase();
  const colorKey = (c: MergedSizeGridVariant) => String(c.color ?? "").trim().toLowerCase();

  // Sizes a colour already has, in any size group of its brand: never offered again.
  const haveByColor = new Map<string, Set<string>>();
  const buckets = new Map<string, { sizeGroupId: string | null; cells: MergedSizeGridVariant[] }>();
  for (const c of cells) {
    const colour = `${brandKey(c)}|${colorKey(c)}`;
    const have = haveByColor.get(colour) ?? new Set<string>();
    have.add(sizeTextKey(c.size));
    haveByColor.set(colour, have);
    const key = `${brandKey(c)}|${c.size_group_id || ""}`;
    const bucket = buckets.get(key) ?? { sizeGroupId: c.size_group_id || null, cells: [] };
    bucket.cells.push(c);
    buckets.set(key, bucket);
  }

  const out: MissingSizeCell[] = [];
  for (const [bucketKey, bucket] of buckets) {
    // A size group with a size list: only its sizes (a stray size 5 or "None" saved on another
    // colour of a 6-11 article is not offered to every colour). No size group: the sizes the
    // article's other colours have.
    const wanted = new Map<string, string>();
    const groupList = ((bucket.sizeGroupId ? options.groupSizes?.(bucket.sizeGroupId) : null) ?? [])
      .map((size) => String(size ?? "").trim())
      .filter(isRealSizeText);
    const source = groupList.length > 0 ? groupList : bucket.cells.map((c) => String(c.size ?? "").trim());
    for (const text of source) {
      if (isRealSizeText(text) && !wanted.has(sizeTextKey(text))) wanted.set(sizeTextKey(text), text);
    }

    const byColor = new Map<string, MergedSizeGridVariant[]>();
    for (const c of bucket.cells) byColor.set(colorKey(c), [...(byColor.get(colorKey(c)) ?? []), c]);
    for (const [colour, list] of byColor) {
      const have = haveByColor.get(`${brandKey(list[0])}|${colour}`) ?? new Set<string>();
      const missing = [...wanted.entries()].filter(([key]) => !have.has(key));
      if (missing.length === 0) continue;
      // The colour's main price lot in this group: most sizes, then the dearer one.
      const lots = new Map<string, MergedSizeGridVariant[]>();
      for (const c of list) {
        const key = `${priceLotKey(c.sale_price)}|${priceLotKey(c.mrp)}`;
        lots.set(key, [...(lots.get(key) ?? []), c]);
      }
      const lot = [...lots.values()].sort(
        (a, b) => b.length - a.length || (Number(b[0].sale_price) || 0) - (Number(a[0].sale_price) || 0),
      )[0];
      const rep = lot[0];
      for (const [key, size] of missing) {
        have.add(key);
        out.push({
          id: `missing-size::${bucketKey}::${rep.color ?? ""}::${size}`,
          product_id: rep.product_id,
          product_name: rep.product_name,
          size,
          color: rep.color,
          barcode: null,
          sale_price: rep.sale_price,
          mrp: rep.mrp,
          pur_price: rep.pur_price,
          stock_qty: 0,
          variant_ids: [],
          size_group_id: rep.size_group_id ?? null,
          isCustomSize: true,
          missingSize: true,
        });
      }
    }
  }
  return out;
}
