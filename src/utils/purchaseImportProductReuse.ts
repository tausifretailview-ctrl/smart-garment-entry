/**
 * Purchase Excel import (Dec 2026): a bill imported, deleted because details were missing, and
 * imported again from a corrected file made a second product master with the same name (the
 * first file had no category / style, the second had them, so the import did not recognise the
 * product). One product name is one product master in a shop (the database rule
 * idx_unique_active_product_name_per_org), so the import now reuses the product with that name
 * and fills in the details the master is missing.
 */

/** The product name as the one-name-per-shop rule compares it (LOWER(TRIM(name))). */
export function importProductNameKey(name: unknown): string {
  return String(name ?? "").trim().toLowerCase();
}

/** Details the import may fill on an existing product master when the master has none. */
export const IMPORT_FILLABLE_PRODUCT_FIELDS = ["brand", "category", "style", "hsn_code"] as const;
export type ImportFillableProductField = (typeof IMPORT_FILLABLE_PRODUCT_FIELDS)[number];

type Details = Partial<Record<ImportFillableProductField, unknown>>;

const text = (v: unknown) => String(v ?? "").trim();

/**
 * The details an Excel row adds to an existing product master: only fields the master has
 * blank and the row has filled. A detail the master already has is never changed.
 */
export function blankProductDetailsFromRow(
  master: Details,
  row: Details,
): Partial<Record<ImportFillableProductField, string>> {
  const patch: Partial<Record<ImportFillableProductField, string>> = {};
  for (const field of IMPORT_FILLABLE_PRODUCT_FIELDS) {
    const value = text(row[field]);
    if (value && !text(master[field])) patch[field] = value;
  }
  return patch;
}
