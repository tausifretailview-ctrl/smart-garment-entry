/**
 * The product form's MRP box when an existing product is opened (Edit / Copy).
 *
 * The products table has no MRP of its own (each size line keeps its MRP), so the box used to
 * open empty, and in a shop with MRP on, Save then asked for MRP even when only the size group
 * changed (JINDAL, Dec 2026). Fill it with the MRP most of the live size lines carry (the
 * higher one on a tie); blank when no line has an MRP.
 */
export function defaultMrpFromVariants(
  variants: ReadonlyArray<{ mrp?: number | string | null; active?: boolean | null; deleted_at?: string | null }> | null | undefined,
): number | undefined {
  const counts = new Map<number, number>();
  for (const v of variants ?? []) {
    if (v.active === false || v.deleted_at) continue;
    const mrp = Number(v.mrp);
    if (!Number.isFinite(mrp) || mrp <= 0) continue;
    counts.set(mrp, (counts.get(mrp) ?? 0) + 1);
  }
  let best: number | undefined;
  let bestCount = 0;
  for (const [mrp, n] of counts) {
    if (n > bestCount || (n === bestCount && best !== undefined && mrp > best)) {
      best = mrp;
      bestCount = n;
    }
  }
  return best;
}
