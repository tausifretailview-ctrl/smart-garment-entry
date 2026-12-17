export type SizeGroupBoxSection<T> = { key: string; label: string | null; variants: T[] };

/**
 * A colour's size boxes split into one row per size group (Sale Order, Dec 2026: BINGO VELCRO has
 * kids 8X10 / 11X1 and adult 2X5 / 6X11 sizes; size 8 kids and size 8 adult are two boxes, each
 * under its own group). Rows go by group name (2X5, 6X11, 8X10, 11X1); boxes keep their order. Without names, or
 * with one group only, it is one unlabelled row (the grid looks as before).
 */
export function splitVariantsBySizeGroup<T extends { size: string; size_group_id?: string | null }>(
  variants: readonly T[],
  sizeGroupNames?: Record<string, string>,
): SizeGroupBoxSection<T>[] {
  if (!sizeGroupNames) return [{ key: "all", label: null, variants: [...variants] }];
  const byGroup = new Map<string, T[]>();
  for (const v of variants) {
    const key = v.size_group_id || "";
    byGroup.set(key, [...(byGroup.get(key) || []), v]);
  }
  if (byGroup.size <= 1) return [{ key: "all", label: null, variants: [...variants] }];
  return Array.from(byGroup.entries())
    .map(([key, list]) => ({
      key: `sg:${key}`,
      label: key ? sizeGroupNames[key] || "—" : "Other sizes",
      variants: list,
      named: Boolean(key),
    }))
    .sort((a, b) =>
      a.named !== b.named ? (a.named ? -1 : 1) : String(a.label).localeCompare(String(b.label), undefined, { numeric: true }),
    )
    .map(({ named: _n, ...section }) => section);
}
