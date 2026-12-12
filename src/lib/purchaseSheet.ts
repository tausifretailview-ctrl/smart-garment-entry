/**
 * Excel-style purchase entry (Dec 2026, wholesale distributors).
 *
 * Settings → Purchase → "Excel-style purchase entry" (purchase_settings.excel_style_entry, off by
 * default). A new purchase bill is typed like a spreadsheet: one row per item, Product Name wide
 * on the left, then Qty, Pur Rate, MRP, Sale Disc %, Sale Rate, GST %, Disc % and Amount (MRP →
 * Sale Disc % → Sale Rate as on Add Product); Category, Brand,
 * Style, HSN, Unit, Colour, Size and Barcode come from the Columns button.
 *
 * A row picked from the suggestions is that existing item. A row typed freely is a new item
 * (`sheet_new`, no sku_id yet): when the bill is saved, the items are made first, the way
 * Product Master → Create products makes them (saveProductMasterRows, sizes the product already
 * has are used), then the bill saves through the normal purchase save, which adds the stock.
 * The normal purchase screen is not changed.
 */
import type { ProductMasterRow, RowResult } from "@/lib/data/productMasterRows";
import { calcSaleFromMrp, saleDiscPercentFromMrp } from "@/utils/productPricingCalc";

export type SheetLine = {
  temp_id: string;
  product_id: string;
  sku_id: string;
  product_name: string;
  size: string;
  qty: number;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  gst_per: number;
  hsn_code: string;
  barcode: string;
  discount_percent: number;
  line_total: number;
  brand?: string;
  category?: string;
  color?: string;
  style?: string;
  uom?: string;
  /** Typed in the Excel-style sheet and not yet in Product Master: made when the bill is saved. */
  sheet_new?: boolean;
};

/** Columns the user can show or hide (Product Name, Qty, Pur Rate, Sale Rate and Amount always show). */
export type SheetColumnKey =
  | "category"
  | "brand"
  | "style"
  | "color"
  | "size"
  | "hsn_code"
  | "uom"
  | "barcode"
  | "mrp"
  | "gst_per"
  | "discount_percent";

export const SHEET_OPTIONAL_COLUMNS: Array<{ key: SheetColumnKey; label: string }> = [
  { key: "category", label: "Category" },
  { key: "brand", label: "Brand" },
  { key: "style", label: "Style" },
  { key: "uom", label: "Unit" },
  { key: "color", label: "Colour" },
  { key: "size", label: "Size" },
  { key: "barcode", label: "Barcode" },
  { key: "mrp", label: "MRP" },
  { key: "hsn_code", label: "HSN" },
  { key: "gst_per", label: "GST %" },
  { key: "discount_percent", label: "Disc %" },
];

const KEYS = new Set<string>(SHEET_OPTIONAL_COLUMNS.map((c) => c.key));

/**
 * Sale Disc % (sheet only, as on Add Product): MRP less this % is the Sale rate. Its column comes
 * with the MRP column, between MRP and Sale rate. It is not saved: a row shows the % typed on it,
 * else what its Sale rate gives off its MRP (1000 → 900 = "10"), else blank.
 */
export function sheetSaleDiscShown(line: Pick<SheetLine, "mrp" | "sale_price">, typed?: string): string {
  if (typed != null) return typed;
  return saleDiscPercentFromMrp(line.mrp, line.sale_price);
}

/** The Sale rate for an MRP and a Sale Disc % (whole rupees, like Add Product); null without an MRP. */
export function sheetSaleFromMrp(mrp: number | null | undefined, discText: string | null | undefined): number | null {
  const m = Number(mrp);
  if (!Number.isFinite(m) || m <= 0) return null;
  const d = Number.parseFloat(String(discText ?? ""));
  return calcSaleFromMrp(m, Number.isFinite(d) ? Math.min(100, Math.max(0, d)) : 0);
}

/** Shown until the user picks: GST % and Disc %, and MRP when the shop uses MRP. */
export function defaultSheetColumns(showMrp: boolean, showHsn = true): SheetColumnKey[] {
  return [
    ...(showHsn ? (["hsn_code"] as const) : []),
    ...(showMrp ? (["mrp"] as const) : []),
    "gst_per",
    "discount_percent",
  ];
}

/**
 * HSN shows by default since Dec 2026. A column choice saved before that gets HSN once
 * (`SHEET_HSN_ADDED_KEY` remembers it), so a user who then unticks HSN keeps it off.
 */
export const SHEET_HSN_ADDED_KEY = "ezzy.purchaseSheet.hsnAdded.v1";

export function sheetColumnsWithHsnOnce(saved: SheetColumnKey[], alreadyAdded: boolean, showHsn: boolean): SheetColumnKey[] {
  if (alreadyAdded || !showHsn || saved.includes("hsn_code")) return saved;
  return [...saved, "hsn_code"];
}

export const SHEET_COLUMNS_STORAGE_KEY = "ezzy.purchaseSheet.columns.v1";
export const SHEET_VIEW_STORAGE_KEY = "ezzy.purchaseSheet.view.v1";

/** The saved column choice, or the default when nothing (or nothing readable) is saved. */
export function readSheetColumns(raw: string | null | undefined, fallback: SheetColumnKey[]): SheetColumnKey[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    return parsed.filter((k): k is SheetColumnKey => typeof k === "string" && KEYS.has(k));
  } catch {
    return fallback;
  }
}

type SettingsLike = { purchase_settings?: unknown } | null | undefined;

export function isPurchaseSheetEnabled(settings: SettingsLike): boolean {
  return (settings?.purchase_settings as { excel_style_entry?: unknown } | null | undefined)?.excel_style_entry === true;
}

export function isSheetNewLine(line: Pick<SheetLine, "sku_id" | "sheet_new">): boolean {
  return !line.sku_id && line.sheet_new === true;
}

const str = (v: unknown) => (v == null ? "" : String(v).trim());
const numStr = (v: number | undefined | null) => (v == null || !Number.isFinite(Number(v)) || Number(v) === 0 ? "" : String(v));

/**
 * The bill's new items as Product Master rows (stock 0: the purchase adds it), with the line
 * index each row came from.
 */
export function sheetLinesToMasterRows(lines: readonly SheetLine[]): { rows: ProductMasterRow[]; indexes: number[] } {
  const rows: ProductMasterRow[] = [];
  const indexes: number[] = [];
  lines.forEach((l, i) => {
    if (!isSheetNewLine(l)) return;
    indexes.push(i);
    rows.push({
      product_name: str(l.product_name),
      brand: str(l.brand),
      category: str(l.category),
      style: str(l.style),
      color: str(l.color),
      size: str(l.size),
      hsn_code: str(l.hsn_code),
      gst_per: l.gst_per == null ? "" : String(l.gst_per),
      uom: str(l.uom),
      pur_price: numStr(l.pur_price),
      sale_price: numStr(l.sale_price),
      mrp: numStr(l.mrp),
      barcode: str(l.barcode),
      opening_qty: "0",
    });
  });
  return { rows, indexes };
}

/**
 * Put the made items on their lines (product, item id, barcode, size "None" when blank). Rows
 * that could not be made stay new and are listed as "Row 3: …" (row = line number on screen).
 */
export function applySheetProductResults<T extends SheetLine>(
  lines: readonly T[],
  indexes: readonly number[],
  results: readonly RowResult[],
): { lines: T[]; errors: string[] } {
  const out = [...lines];
  const errors: string[] = [];
  const byRow = new Map(results.map((r) => [r.index, r]));
  indexes.forEach((lineIndex, rowIndex) => {
    const res = byRow.get(rowIndex);
    const line = out[lineIndex];
    if (res && (res.status === "created" || res.status === "existing") && res.variantId && res.productId) {
      out[lineIndex] = {
        ...line,
        product_id: res.productId,
        sku_id: res.variantId,
        barcode: str(line.barcode) || res.barcode || "",
        size: str(line.size) || "None",
        sheet_new: false,
      };
    } else {
      errors.push(`Row ${lineIndex + 1}: ${res?.message || "item not made"}`);
    }
  });
  return { lines: out, errors };
}

/** A suggestion's item (a size row with its product) as the line's fields. */
export function sheetLineFromVariant(v: {
  id: string;
  size?: string | null;
  color?: string | null;
  barcode?: string | null;
  pur_price?: number | null;
  sale_price?: number | null;
  mrp?: number | null;
  product_id?: string | null;
  products?: {
    id?: string;
    product_name?: string | null;
    brand?: string | null;
    category?: string | null;
    style?: string | null;
    color?: string | null;
    hsn_code?: string | null;
    gst_per?: number | null;
    purchase_gst_percent?: number | null;
    uom?: string | null;
  } | null;
}): Omit<SheetLine, "temp_id" | "qty" | "discount_percent" | "line_total"> {
  const p = v.products ?? {};
  return {
    product_id: str(v.product_id || p.id),
    sku_id: v.id,
    product_name: str(p.product_name),
    size: str(v.size),
    pur_price: Number(v.pur_price) || 0,
    sale_price: Number(v.sale_price) || 0,
    mrp: Number(v.mrp) || 0,
    gst_per: Number(p.purchase_gst_percent ?? p.gst_per) || 0,
    hsn_code: str(p.hsn_code),
    barcode: str(v.barcode),
    brand: str(p.brand),
    category: str(p.category),
    style: str(p.style),
    color: str(v.color || p.color),
    uom: str(p.uom),
    sheet_new: false,
  };
}

type SuggestionLike = { size?: string | null; color?: string | null; products?: { product_name?: string | null; color?: string | null } | null };

/** One name in the suggestion list, with its different size / colour rows (newest first). */
export type SheetSuggestionGroup<V> = { item: V; options: V[] };

const nameKey = (v: SuggestionLike) => str(v.products?.product_name).toLowerCase().replace(/\s+/g, " ");
const optionKey = (v: SuggestionLike) => `${str(v.size).toLowerCase() || "none"}|${str(v.color || v.products?.color).toLowerCase()}`;

/**
 * The shop's items for the name cell, each name once (Dec 2026, Tausif): a product with several
 * barcodes (two rows of the same item saved, or a size bought again at a new rate) showed once per
 * barcode. Rows of one name are grouped; the same size + colour twice is one option (the first,
 * i.e. the newest, is kept). A name with more than one option asks for the size next.
 */
export function sheetGroupSuggestions<V extends SuggestionLike>(items: readonly V[]): SheetSuggestionGroup<V>[] {
  const groups = new Map<string, { options: V[]; seen: Set<string> }>();
  for (const v of items) {
    const k = nameKey(v);
    let g = groups.get(k);
    if (!g) {
      g = { options: [], seen: new Set() };
      groups.set(k, g);
    }
    const o = optionKey(v);
    if (g.seen.has(o)) continue;
    g.seen.add(o);
    g.options.push(v);
  }
  return [...groups.values()].map((g) => ({ item: g.options[0], options: g.options }));
}

/** "3 sizes: S, M, L" / "2 colours: RED, BLUE" for a grouped name ("" when it has one option). */
export function sheetSuggestionOptionsLabel(options: readonly SuggestionLike[]): string {
  if (options.length < 2) return "";
  const sizes = [...new Set(options.map((o) => str(o.size)).filter((s) => s && s.toLowerCase() !== "none"))];
  if (sizes.length > 1) return `${sizes.length} sizes: ${sizes.join(", ")}`;
  const colours = [...new Set(options.map((o) => str(o.color || o.products?.color)).filter(Boolean))];
  if (colours.length > 1) return `${colours.length} colours: ${colours.join(", ")}`;
  return `${options.length} options`;
}

/** The suggestion to pre-select: the first one only when its name is exactly what was typed. */
export function sheetDefaultSuggestion(typed: string, names: readonly string[]): number {
  const k = typed.trim().toLowerCase();
  return k && names.length > 0 && names[0].trim().toLowerCase() === k ? 0 : -1;
}

/** Rows the sheet cannot save: no name, or no qty ("Row 2: qty is missing"). */
export type SheetCellKey = "product_name" | "qty" | "pur_price" | "hsn_code" | "mrp";

/**
 * What is wrong with one sheet row, by cell (Dec 2026, Tausif): every row needs a name and a
 * qty; a NEW item (made in Product Master on save) also needs a Pur rate and, when the shop uses
 * HSN, an HSN code. MRP may be left at 0, but an MRP that is typed cannot be below the Pur rate.
 */
export function sheetLineCellProblems(
  l: Pick<SheetLine, "product_name" | "qty" | "pur_price" | "hsn_code" | "mrp" | "sku_id" | "sheet_new">,
  opts: { requireHsn?: boolean } = {},
): Partial<Record<SheetCellKey, string>> {
  const out: Partial<Record<SheetCellKey, string>> = {};
  if (!str(l.product_name)) out.product_name = "product name is missing";
  if (!(Number(l.qty) > 0)) out.qty = "qty is missing";
  if (isSheetNewLine(l)) {
    if (!(Number(l.pur_price) > 0)) out.pur_price = "pur rate is missing";
    if (opts.requireHsn !== false && !str(l.hsn_code)) out.hsn_code = "HSN is missing";
  }
  const mrp = Number(l.mrp) || 0;
  const pur = Number(l.pur_price) || 0;
  if (mrp > 0 && pur > 0 && mrp < pur) out.mrp = `MRP ${mrp} is less than pur rate ${pur}`;
  return out;
}

export function sheetLineProblems(
  lines: readonly Pick<SheetLine, "product_name" | "qty" | "pur_price" | "hsn_code" | "mrp" | "sku_id" | "sheet_new">[],
  opts: { requireHsn?: boolean } = {},
): string[] {
  const out: string[] = [];
  lines.forEach((l, i) => {
    const p = sheetLineCellProblems(l, opts);
    // A row with no name: that alone is said (the rest follows once it has one).
    const msgs = p.product_name ? [p.product_name] : Object.values(p);
    if (msgs.length > 0) out.push(`Row ${i + 1}: ${msgs.join(", ")}`);
  });
  return out;
}
