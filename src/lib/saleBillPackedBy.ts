/**
 * Sale Bill "Packed by" (Tausif, 18 Dec 2026): the staff member who packed the bill's goods.
 * Saved as `packed_by` inside sales.b2b_details, the same key Dispatch packing uses, so no new
 * column is needed. The Sale dashboard reads it as `packed_by:b2b_details->>packed_by`.
 */

type Json = Record<string, unknown>;

function asObject(raw: unknown): Json | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Json) : null;
}

/** The packer's name on a bill's b2b_details ("" when none). */
export function packedByOf(raw: unknown): string {
  const v = asObject(raw)?.packed_by;
  return typeof v === "string" ? v.trim() : "";
}

/**
 * b2b_details with `packed_by` set (or removed when blank); every other key is kept.
 * Null when nothing is left, so a plain bill keeps an empty column.
 */
export function withPackedBy(raw: unknown, name: string): Json | null {
  const next: Json = { ...(asObject(raw) ?? {}) };
  const clean = String(name || "").trim();
  if (clean) next.packed_by = clean;
  else delete next.packed_by;
  return Object.keys(next).length ? next : null;
}
