/**
 * Size group parts (Tausif, 1 Jan 2027, KS FOOTWEAR: "divide size group, S means small size,
 * 1 size group into 2-3"). A long kids group (7S … 13S, 1 … 5) is split into 2 or 3 parts in
 * Settings → Product → Size Groups. Only the qty windows change: each part gets its own block
 * (own table and rate box) instead of one long row. Products, barcodes and stock stay as they are.
 *
 * Saved on size_groups.parts (SQL 246) as [{ name, sizes }]. No parts (or one) = no split.
 */

export type SizeGroupPart = { name: string; sizes: string[] };

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

/** Parts of a size_groups row as saved, cleaned: only parts with sizes; fewer than 2 = none. */
export function readSizeGroupParts(raw: unknown): SizeGroupPart[] {
  if (!Array.isArray(raw)) return [];
  const out: SizeGroupPart[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") continue;
    const rec = p as { name?: unknown; sizes?: unknown };
    const sizes = Array.isArray(rec.sizes) ? rec.sizes.map((s) => String(s ?? "").trim()).filter(Boolean) : [];
    if (!sizes.length) continue;
    out.push({ name: String(rec.name ?? "").trim(), sizes });
  }
  return out.length >= 2 ? out : [];
}

/** Group id → its parts, for groups that are split. */
export function sizeGroupPartsById(
  rows: readonly { id: string; parts?: unknown }[] | null | undefined,
): Record<string, SizeGroupPart[]> {
  const out: Record<string, SizeGroupPart[]> = {};
  for (const r of rows || []) {
    const parts = readSizeGroupParts((r as { parts?: unknown }).parts);
    if (parts.length) out[r.id] = parts;
  }
  return out;
}

/** Index of the part that has this size, or -1 (a size added to the group after the split). */
export function partIndexOfSize(parts: readonly SizeGroupPart[], size: string): number {
  const key = norm(size);
  return parts.findIndex((p) => p.sizes.some((s) => norm(s) === key));
}

/** The name shown on a part's block: its own name, else its first–last size. */
export function sizeGroupPartLabel(part: SizeGroupPart, index: number): string {
  if (part.name) return part.name;
  const first = part.sizes[0];
  const last = part.sizes[part.sizes.length - 1];
  if (!first) return `Part ${index + 1}`;
  return first === last ? first : `${first}–${last}`;
}

/**
 * First guess for a new split: sizes with an "S" (2S, 10S, S8: small / kids sizes) in part 1,
 * the rest in part 2. Returns the part number (0-based) for each size, in the group's order.
 */
export function guessSizeParts(sizes: readonly string[]): number[] {
  const small = (s: string) => /^\s*s\s*\d|\d\s*s\s*$/i.test(s);
  const anySmall = sizes.some(small);
  const anyOther = sizes.some((s) => !small(s));
  if (anySmall && anyOther) return sizes.map((s) => (small(s) ? 0 : 1));
  // No S sizes: split in the middle.
  const half = Math.ceil(sizes.length / 2);
  return sizes.map((_, i) => (i < half ? 0 : 1));
}

/** Parts to save from each size's part number. Empty parts are dropped; < 2 parts = no split. */
export function buildSizeGroupParts(
  sizes: readonly string[],
  partOfSize: readonly number[],
  names: readonly string[],
): SizeGroupPart[] {
  const count = Math.max(0, ...partOfSize) + 1;
  const parts: SizeGroupPart[] = [];
  for (let p = 0; p < count; p++) {
    const list = sizes.filter((_, i) => (partOfSize[i] ?? 0) === p);
    if (list.length) parts.push({ name: (names[p] || "").trim(), sizes: list });
  }
  return parts.length >= 2 ? parts : [];
}

/**
 * Blocks of one size group in a qty window: one per part, in part order, then "Other sizes" for
 * sizes no part has. Unsplit groups give one block with all rows. `rows` keep their order.
 */
export function splitRowsByParts<R extends { size: string }>(
  rows: readonly R[],
  parts: readonly SizeGroupPart[] | undefined,
): { part: number; label: string | null; rows: R[] }[] {
  if (!parts || parts.length < 2) return [{ part: -1, label: null, rows: [...rows] }];
  const blocks: { part: number; label: string | null; rows: R[] }[] = parts.map((p, i) => ({
    part: i,
    label: sizeGroupPartLabel(p, i),
    rows: [],
  }));
  const other: R[] = [];
  for (const r of rows) {
    const i = partIndexOfSize(parts, r.size);
    if (i >= 0) blocks[i].rows.push(r);
    else other.push(r);
  }
  const out = blocks.filter((b) => b.rows.length);
  if (other.length) out.push({ part: parts.length, label: "Other sizes", rows: other });
  return out.length ? out : [{ part: -1, label: null, rows: [...rows] }];
}
