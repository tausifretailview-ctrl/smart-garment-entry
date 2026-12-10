/**
 * Product Entry → Import from Excel: "Size Group" column and "update products already in
 * the software" (Dec 2026, DEEJAY & SONS).
 *
 * The old import only created: a product or size already in the software was skipped, so a
 * second, corrected stock file changed nothing (no stock, no size group, no prices). In
 * update mode a row that matches an existing size (by barcode, else by product + size)
 * overwrites the details whose cells are filled and sets the stock to the file's quantity.
 * A blank cell never clears a value.
 */
import { parseLocalizedNumber, EMPTY_IMPORT_SIZE } from "@/utils/excelImportUtils";

export type ExistingImportProduct = {
  id: string;
  product_name: string | null;
  category?: string | null;
  brand?: string | null;
  style?: string | null;
  color?: string | null;
  hsn_code?: string | null;
  gst_per?: number | null;
  uom?: string | null;
  default_pur_price?: number | null;
  default_sale_price?: number | null;
  size_group_id?: string | null;
};

export type ExistingImportVariant = {
  id: string;
  product_id: string;
  size: string | null;
  barcode: string | null;
  stock_qty: number | null;
  pur_price?: number | null;
  sale_price?: number | null;
  mrp?: number | null;
};

export type ImportSizeGroup = { id: string; group_name: string; sizes: unknown };

/** Same as normalizeSizeGroupName (sizeGroupActions), kept here so this file has no client imports. */
export const normalizeImportSizeGroupName = (name: string): string => name.trim().replace(/\s+/g, " ");

export const sizeGroupKey = (name: unknown): string =>
  normalizeImportSizeGroupName(String(name ?? "")).toLowerCase();

const text = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

/** A filled number cell, else null (blank / not a number). */
export function importCellNumber(v: unknown): number | null {
  if (text(v) === "") return null;
  const n = parseLocalizedNumber(v as string | number);
  return Number.isFinite(n) ? n : null;
}

export function groupSizesList(sizes: unknown): string[] {
  if (Array.isArray(sizes)) return sizes.map((s) => text(s)).filter(Boolean);
  if (typeof sizes === "string") return sizes.split(",").map((s) => s.trim()).filter(Boolean);
  return [];
}

export type SizeGroupPlan = {
  key: string;
  /** Existing group id, or null when the group is new. */
  id: string | null;
  name: string;
  /** New group: all its sizes. Existing group: the sizes to append (never removes any). */
  sizesToAdd: string[];
  currentSizes: string[];
};

/**
 * Size groups named in the file: an existing group (same name, any case / spacing) gets the
 * file's sizes it lacks appended; an unknown name becomes a new group with the file's sizes
 * in file order. "None" (no size) is never added to a group.
 */
export function planImportSizeGroups(
  rows: Record<string, unknown>[],
  existing: ImportSizeGroup[],
): Map<string, SizeGroupPlan> {
  const byKey = new Map<string, ImportSizeGroup>();
  for (const g of existing) {
    const k = sizeGroupKey(g.group_name);
    if (k && !byKey.has(k)) byKey.set(k, g);
  }
  const plans = new Map<string, SizeGroupPlan>();
  for (const row of rows) {
    const name = normalizeImportSizeGroupName(text(row.size_group));
    const key = name.toLowerCase();
    if (!key) continue;
    let plan = plans.get(key);
    if (!plan) {
      const g = byKey.get(key);
      plan = {
        key,
        id: g?.id ?? null,
        name: g?.group_name ?? name,
        sizesToAdd: [],
        currentSizes: g ? groupSizesList(g.sizes) : [],
      };
      plans.set(key, plan);
    }
    const size = text(row.size);
    if (!size || size.toLowerCase() === EMPTY_IMPORT_SIZE.toLowerCase()) continue;
    const has = (list: string[]) => list.some((s) => s.toLowerCase() === size.toLowerCase());
    if (!has(plan.currentSizes) && !has(plan.sizesToAdd)) plan.sizesToAdd.push(size);
  }
  return plans;
}

const sameText = (a: unknown, b: unknown) => text(a) === text(b);
const sameNumber = (a: unknown, b: number) => Number(a ?? 0) === b;

/**
 * Product columns to overwrite from the first row of a product: only filled cells that
 * differ. `sizeGroupId` is the id the row's Size Group resolved to (undefined = no cell).
 */
export function productPatchFromRow(
  row: Record<string, unknown>,
  current: ExistingImportProduct,
  opts: { sizeGroupId?: string; uom?: string },
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of ["category", "brand", "style", "color", "hsn_code"] as const) {
    const v = text(row[key]);
    if (v && !sameText(v, current[key])) patch[key] = v;
  }
  const gst = importCellNumber(row.gst_per);
  if (gst !== null && gst >= 0 && !sameNumber(current.gst_per, gst)) {
    patch.gst_per = gst;
    patch.purchase_gst_percent = gst;
    patch.sale_gst_percent = gst;
  }
  if (opts.uom && text(row.uom) && !sameText(opts.uom, current.uom)) patch.uom = opts.uom;
  const pur = importCellNumber(row.default_pur_price);
  if (pur !== null && pur >= 0 && !sameNumber(current.default_pur_price, pur)) patch.default_pur_price = pur;
  const sale = importCellNumber(row.default_sale_price);
  if (sale !== null && sale >= 0 && !sameNumber(current.default_sale_price, sale)) patch.default_sale_price = sale;
  if (opts.sizeGroupId && opts.sizeGroupId !== current.size_group_id) patch.size_group_id = opts.sizeGroupId;
  return patch;
}

/** Size (variant) prices to overwrite: filled cells that differ. */
export function variantPatchFromRow(
  row: Record<string, unknown>,
  current: ExistingImportVariant,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const pur = importCellNumber(row.default_pur_price);
  if (pur !== null && pur >= 0 && !sameNumber(current.pur_price, pur)) patch.pur_price = pur;
  const sale = importCellNumber(row.default_sale_price);
  if (sale !== null && sale >= 0 && !sameNumber(current.sale_price, sale)) patch.sale_price = sale;
  const mrp = importCellNumber(row.mrp);
  if (mrp !== null && mrp >= 0 && !sameNumber(current.mrp, mrp)) patch.mrp = mrp;
  return patch;
}

/**
 * The existing size a row updates: its barcode first (any product of the shop), else the
 * same size of the product it was grouped under.
 */
export function findVariantForRow(
  row: Record<string, unknown>,
  productId: string | undefined,
  byBarcode: Map<string, ExistingImportVariant>,
  byProductSize: Map<string, ExistingImportVariant>,
): ExistingImportVariant | undefined {
  const barcode = text(row.barcode);
  if (barcode) {
    const hit = byBarcode.get(barcode);
    if (hit) return hit;
  }
  if (!productId) return undefined;
  return byProductSize.get(`${productId}|${text(row.size).toLowerCase()}`);
}

export function indexImportVariants(variants: ExistingImportVariant[]): {
  byBarcode: Map<string, ExistingImportVariant>;
  byProductSize: Map<string, ExistingImportVariant>;
} {
  const byBarcode = new Map<string, ExistingImportVariant>();
  const byProductSize = new Map<string, ExistingImportVariant>();
  for (const v of variants) {
    const b = text(v.barcode);
    if (b && !byBarcode.has(b)) byBarcode.set(b, v);
    const k = `${v.product_id}|${text(v.size).toLowerCase()}`;
    if (!byProductSize.has(k)) byProductSize.set(k, v);
  }
  return { byBarcode, byProductSize };
}
