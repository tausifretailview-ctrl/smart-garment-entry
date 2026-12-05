/**
 * Field Sales order search: the article the salesman typed comes first.
 *
 * Search "5102" also finds items whose barcode only contains 5102 (e.g. 1945 with barcode
 * …5102…). Those came first (Dec 2026, Red Chief at a shoe shop), because the old sort read the
 * name from a path it could not resolve and changed nothing. Order now:
 * 0 exact name / style / barcode, 1 name or style starts with it, 2 a barcode starts with it,
 * 3 a word of the name starts with it, 4 the name or style contains it, 5 anything else (a
 * barcode or colour contains it).
 * Equal ranks keep the order they came in (most stock first).
 */
export type FieldSalesSearchEntry = {
  product: { product_name?: string | null; style?: string | null };
  variants: ReadonlyArray<{ barcode?: string | null }>;
};

export function fieldSalesSearchRank(entry: FieldSalesSearchEntry, term: string): number {
  const t = term.trim().toLowerCase();
  if (!t) return 0;
  const name = String(entry.product.product_name ?? "").trim().toLowerCase();
  const style = String(entry.product.style ?? "").trim().toLowerCase();
  const barcodes = entry.variants.map((v) => String(v.barcode ?? "").trim().toLowerCase()).filter(Boolean);

  if (name === t || style === t || barcodes.includes(t)) return 0;
  if (name.startsWith(t) || style.startsWith(t)) return 1;
  if (barcodes.some((b) => b.startsWith(t))) return 2;
  if (name.split(/[\s\-_/()]+/).some((w) => w.startsWith(t))) return 3;
  if (name.includes(t) || style.includes(t)) return 4;
  return 5;
}

export function sortFieldSalesSearchResults<T extends FieldSalesSearchEntry>(entries: readonly T[], term: string): T[] {
  return entries
    .map((entry, index) => ({ entry, index, rank: fieldSalesSearchRank(entry, term) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((x) => x.entry);
}
