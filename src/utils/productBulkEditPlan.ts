import { cleanProductName } from "@/utils/productNameMerge";
import { canonicalizeProductBrand } from "@/utils/productBrandUtils";
import { productHsnGstColumns } from "@/lib/data/productHsnGstBulk";

/**
 * Product Master → tick products → "Edit selected" (Dec 2026, JINDAL): change name, brand,
 * category, style, size group, HSN, GST % and status of many products in one go. This file is
 * the pure part: what each product would become (preview) and which columns to write.
 * Colour is not here: it also goes on every size line (updateProductsHsnGst).
 */

export type BulkNameEdit =
  | { mode: "set"; value: string }
  | { mode: "replace"; find: string; replace: string }
  | { mode: "prefix"; value: string }
  | { mode: "suffix"; value: string };

export type BulkEditPatch = {
  name?: BulkNameEdit;
  /** "" clears it. */
  brand?: string;
  category?: string;
  style?: string;
  /** null takes the size group off. */
  sizeGroupId?: string | null;
  hsn?: string;
  gstPercent?: number;
  status?: "active" | "inactive";
};

export type BulkEditProduct = {
  id: string;
  product_name: string | null;
  brand: string | null;
  category: string | null;
  style: string | null;
  size_group_id: string | null;
  hsn_code: string | null;
  gst_per: number | null;
  sale_gst_percent?: number | null;
  purchase_gst_percent?: number | null;
  status: string | null;
};

export type BulkEditColumn =
  | "product_name"
  | "brand"
  | "category"
  | "style"
  | "size_group_id"
  | "hsn_code"
  | "gst_per"
  | "sale_gst_percent"
  | "purchase_gst_percent"
  | "status";

export type BulkEditChange = { label: string; from: string; to: string };

export type BulkEditPlanRow = {
  id: string;
  name: string;
  /** Shown in the preview: old → new, only what really changes. */
  changes: BulkEditChange[];
  /** Columns to write (new values). */
  columns: Partial<Record<BulkEditColumn, string | number | null>>;
  /** The same columns as they are now, for Undo. */
  previous: Partial<Record<BulkEditColumn, string | number | null>>;
  /** Why this product can't be changed (e.g. its name would be empty). */
  problem?: string;
};

const text = (v: unknown) => String(v ?? "").trim();
const orNull = (v: string) => (v ? v : null);

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The product's new name, or the old one when the edit leaves it as it is. */
export function applyNameEdit(oldName: string, edit: BulkNameEdit): string {
  switch (edit.mode) {
    case "set":
      return cleanProductName(edit.value);
    case "replace": {
      const find = edit.find.trim() ? edit.find : "";
      if (!find) return cleanProductName(oldName);
      return cleanProductName(oldName.replace(new RegExp(escapeRegExp(find), "gi"), edit.replace));
    }
    case "prefix":
      return cleanProductName(`${edit.value} ${oldName}`);
    case "suffix":
      return cleanProductName(`${oldName} ${edit.value}`);
  }
}

/** Whether the patch asks for any change at all. */
export function bulkEditPatchIsEmpty(patch: BulkEditPatch): boolean {
  return Object.values(patch).every((v) => v === undefined);
}

export function planBulkProductEdit(
  products: readonly BulkEditProduct[],
  patch: BulkEditPatch,
  sizeGroupName: (id: string | null) => string = (id) => id ?? "",
): BulkEditPlanRow[] {
  const gstCols = productHsnGstColumns({ hsn: patch.hsn, gstPercent: patch.gstPercent });
  return products.map((p) => {
    const row: BulkEditPlanRow = { id: p.id, name: text(p.product_name), changes: [], columns: {}, previous: {} };
    const put = (col: BulkEditColumn, oldVal: string | number | null, newVal: string | number | null) => {
      if ((oldVal ?? "") === (newVal ?? "")) return false;
      row.columns[col] = newVal;
      row.previous[col] = oldVal;
      return true;
    };
    const show = (label: string, from: string, to: string) => row.changes.push({ label, from: from || "—", to: to || "—" });

    if (patch.name) {
      const oldName = p.product_name ?? "";
      const next = applyNameEdit(oldName, patch.name);
      if (!next) row.problem = "Name would be empty";
      else if (put("product_name", oldName, next)) show("Name", oldName, next);
    }
    if (patch.brand !== undefined) {
      const next = orNull(canonicalizeProductBrand(patch.brand));
      if (put("brand", p.brand ?? null, next)) show("Brand", text(p.brand), next ?? "");
    }
    if (patch.category !== undefined) {
      const next = orNull(text(patch.category));
      if (put("category", p.category ?? null, next)) show("Category", text(p.category), next ?? "");
    }
    if (patch.style !== undefined) {
      const next = orNull(text(patch.style));
      if (put("style", p.style ?? null, next)) show("Style", text(p.style), next ?? "");
    }
    if (patch.sizeGroupId !== undefined) {
      if (put("size_group_id", p.size_group_id ?? null, patch.sizeGroupId)) {
        show("Size group", sizeGroupName(p.size_group_id ?? null), sizeGroupName(patch.sizeGroupId));
      }
    }
    if (gstCols.hsn_code !== undefined && put("hsn_code", p.hsn_code ?? null, gstCols.hsn_code)) {
      show("HSN", text(p.hsn_code), String(gstCols.hsn_code));
    }
    if (gstCols.gst_per !== undefined) {
      const n = Number(gstCols.gst_per);
      const a = put("gst_per", p.gst_per ?? null, n);
      const b = put("sale_gst_percent", p.sale_gst_percent ?? null, n);
      const c = put("purchase_gst_percent", p.purchase_gst_percent ?? null, n);
      if (a || b || c) show("GST %", p.gst_per == null ? "" : `${p.gst_per}%`, `${n}%`);
    }
    if (patch.status !== undefined) {
      const oldStatus = p.status || "active";
      if (put("status", oldStatus, patch.status)) show("Status", oldStatus, patch.status);
    }
    if (row.problem) {
      row.columns = {};
      row.previous = {};
    }
    return row;
  });
}

/** Products that get exactly the same columns, together (one request per 200 of them). */
export function groupByColumns(
  rows: ReadonlyArray<{ id: string; columns: Partial<Record<string, unknown>> }>,
): Array<{ columns: Record<string, unknown>; ids: string[] }> {
  const groups = new Map<string, { columns: Record<string, unknown>; ids: string[] }>();
  for (const r of rows) {
    const columns = r.columns as Record<string, unknown>;
    if (Object.keys(columns).length === 0) continue;
    const key = JSON.stringify(Object.keys(columns).sort().map((k) => [k, columns[k]]));
    const g = groups.get(key) ?? { columns, ids: [] };
    g.ids.push(r.id);
    groups.set(key, g);
  }
  return [...groups.values()];
}
