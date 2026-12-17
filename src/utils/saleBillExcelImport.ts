/**
 * Sale Bill → Import Excel: a wholesale order sheet (barcode or item name + size, qty,
 * optional rate / MRP / disc %) becomes bill lines in one go, like Purchase Bill import.
 *
 * Pure helpers only (no database): read the mapped rows, match them to the shop's items,
 * and check stock. SalesInvoice.tsx reads the items and puts the lines on the bill.
 */
import type { TargetField } from "@/utils/excelImportUtils";

export const saleBillImportFields: TargetField[] = [
  { key: "barcode", label: "Barcode", type: "text" },
  { key: "item_name", label: "Item Name", type: "text" },
  { key: "size", label: "Size", type: "text" },
  { key: "color", label: "Colour", type: "text" },
  { key: "qty", label: "Quantity", type: "number", required: true },
  { key: "sale_rate", label: "Sale Rate (optional)", type: "number" },
  { key: "mrp", label: "MRP (optional)", type: "number" },
  { key: "discount_percent", label: "Disc % (optional)", type: "number" },
];

export const saleBillImportSampleData = [
  { barcode: "10001084", item_name: "", size: "", color: "", qty: 24, sale_rate: "", mrp: "", discount_percent: "" },
  { barcode: "10001085", item_name: "", size: "", color: "", qty: 12, sale_rate: 450, mrp: 899, discount_percent: 5 },
  { barcode: "", item_name: "Cotton Shirt", size: "L", color: "Blue", qty: 30, sale_rate: "", mrp: "", discount_percent: "" },
];

export const SALE_BILL_IMPORT_SAMPLE_FILE = "Sale_Bill_Import_Sample.xlsx";

/** One wanted line read from the file. */
export interface SaleImportRow {
  /** Excel row number (for the report). */
  rowNumber: number;
  barcode: string;
  itemName: string;
  size: string;
  color: string;
  qty: number;
  rate: number | null;
  mrp: number | null;
  discountPercent: number | null;
}

export interface SaleImportSkip {
  rowNumber: number;
  label: string;
  reason: string;
}

const SUMMARY_WORDS = /^(grand\s+)?(sub[\s-]?)?total\b|^net\b|^gross\b/i;

const cleanText = (v: unknown): string =>
  v === undefined || v === null ? "" : String(v).replace(/\s+/g, " ").trim();

/** "1,250.50" / "₹ 450" / 12 → number; blank → null. */
export const readImportNumber = (v: unknown): number | null => {
  if (v === undefined || v === null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** Sizes a sheet writes for "no size". */
const isNoSize = (s: string) => !s || /^(none|na|n\/a|-|free|freesize|free size)$/i.test(s.trim());

export const normSize = (s: unknown) => {
  const t = cleanText(s);
  return isNoSize(t) ? "" : t.toLowerCase();
};
export const normName = (s: unknown) => cleanText(s).toLowerCase();

/**
 * Mapped rows (keys from saleBillImportFields) → wanted lines.
 * Item names written once per group are carried down to the size rows under them.
 * Blank, total and zero-qty rows are left out; rows that cannot be read are reported.
 */
export function readSaleImportRows(
  mapped: Record<string, unknown>[],
  headerRowIndex = 0,
): { rows: SaleImportRow[]; skipped: SaleImportSkip[] } {
  const rows: SaleImportRow[] = [];
  const skipped: SaleImportSkip[] = [];
  let carryName = "";
  mapped.forEach((raw, index) => {
    const rowNumber = headerRowIndex + 2 + index;
    const barcode = cleanText(raw.barcode);
    let itemName = cleanText(raw.item_name);
    const qtyValue = readImportNumber(raw.qty);
    const isBlank = Object.values(raw).every((v) => cleanText(v) === "");
    if (isBlank) return;
    if (!barcode && SUMMARY_WORDS.test(itemName)) return;
    if (itemName) carryName = itemName;
    else if (!barcode && carryName && qtyValue != null) itemName = carryName;

    const label = barcode || [itemName, cleanText(raw.size)].filter(Boolean).join(" ") || "(blank)";
    if (!barcode && !itemName) {
      skipped.push({ rowNumber, label, reason: "No barcode or item name" });
      return;
    }
    if (qtyValue == null) {
      skipped.push({ rowNumber, label, reason: "No quantity" });
      return;
    }
    if (qtyValue <= 0) return; // 0 qty in an order sheet = not wanted
    const rate = readImportNumber(raw.sale_rate);
    const mrp = readImportNumber(raw.mrp);
    const disc = readImportNumber(raw.discount_percent);
    rows.push({
      rowNumber,
      barcode,
      itemName,
      size: cleanText(raw.size),
      color: cleanText(raw.color),
      qty: qtyValue,
      rate: rate != null && rate > 0 ? rate : null,
      mrp: mrp != null && mrp > 0 ? mrp : null,
      discountPercent: disc != null && disc >= 0 && disc <= 100 ? disc : null,
    });
  });
  return { rows, skipped };
}

/** Item row as read from product_variants with its product. */
export interface SaleImportVariant {
  id: string;
  barcode?: string | null;
  size?: string | null;
  color?: string | null;
  stock_qty?: number | null;
  active?: boolean | null;
  products?: { product_name?: string | null; color?: string | null; product_type?: string | null } | null;
}

export type SaleImportMatch<V extends SaleImportVariant> =
  | { kind: "found"; variant: V }
  | { kind: "missing"; reason: string };

/** Best of several items with the same barcode / name+size: active, then most stock. */
function pickBest<V extends SaleImportVariant>(list: V[]): V {
  return [...list].sort((a, b) => {
    const act = Number(b.active !== false) - Number(a.active !== false);
    if (act !== 0) return act;
    return (Number(b.stock_qty) || 0) - (Number(a.stock_qty) || 0);
  })[0];
}

/**
 * Find the item for one wanted line. Barcode first (any case); else item name + size
 * (+ colour when given). A name with several sizes and no size in the file is not guessed.
 */
export function matchSaleImportRow<V extends SaleImportVariant>(
  row: SaleImportRow,
  byBarcode: Map<string, V[]>,
  byName: Map<string, V[]>,
): SaleImportMatch<V> {
  if (row.barcode) {
    const hits = byBarcode.get(row.barcode.toLowerCase()) || [];
    if (hits.length) return { kind: "found", variant: pickBest(hits) };
    if (!row.itemName) return { kind: "missing", reason: "Barcode not found" };
  }
  const named = byName.get(normName(row.itemName)) || [];
  if (!named.length) return { kind: "missing", reason: row.barcode ? "Barcode and item name not found" : "Item name not found" };
  const wantSize = normSize(row.size);
  const wantColor = normName(row.color);
  let hits = named.filter((v) => normSize(v.size) === wantSize);
  if (!hits.length && !wantSize) {
    const sizes = new Set(named.map((v) => normSize(v.size)));
    if (sizes.size === 1) hits = named;
    else return { kind: "missing", reason: "Size needed (item has several sizes)" };
  }
  if (!hits.length) return { kind: "missing", reason: `Size ${row.size} not found for this item` };
  if (wantColor) {
    const coloured = hits.filter(
      (v) => normName(v.color || v.products?.color) === wantColor,
    );
    if (coloured.length) hits = coloured;
    else if (new Set(hits.map((v) => normName(v.color || v.products?.color))).size > 1) {
      return { kind: "missing", reason: `Colour ${row.color} not found for this item` };
    }
  }
  return { kind: "found", variant: pickBest(hits) };
}

export const groupVariantsByBarcode = <V extends SaleImportVariant>(list: V[]) => {
  const map = new Map<string, V[]>();
  for (const v of list) {
    const key = cleanText(v.barcode).toLowerCase();
    if (!key) continue;
    const arr = map.get(key);
    if (arr) { if (!arr.some((x) => x.id === v.id)) arr.push(v); } else map.set(key, [v]);
  }
  return map;
};

export const groupVariantsByName = <V extends SaleImportVariant>(list: V[]) => {
  const map = new Map<string, V[]>();
  for (const v of list) {
    const key = normName(v.products?.product_name);
    if (!key) continue;
    const arr = map.get(key);
    if (arr) { if (!arr.some((x) => x.id === v.id)) arr.push(v); } else map.set(key, [v]);
  }
  return map;
};

/** Split a list into chunks (for `.in(...)` reads). */
export function chunkList<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
