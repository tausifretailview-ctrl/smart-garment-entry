import type { CustomerFinancialSnapshot } from "@/utils/customerFinancialSnapshot";

/** How long a customer's balance from an earlier picker search is reused (same as the query's staleTime). */
export const PICKER_SNAPSHOT_REUSE_MS = 60 * 1000;

export type CachedSnapshotQuery = {
  data: Record<string, CustomerFinancialSnapshot> | undefined;
  updatedAt: number;
  invalidated: boolean;
};

/**
 * Customer picker searches ("ra", "ram", "rame"...) mostly show customers an earlier search already
 * showed. Their balances, fetched within the last minute and not invalidated by a bill or payment
 * since, are reused; only the rest go to the database (get_customer_financial_snapshot_batch was
 * 13k calls at 0.3 s each in a week, 27 Dec 2026).
 */
export function reusePickerSnapshots(
  ids: string[],
  cached: CachedSnapshotQuery[],
  now: number,
  maxAgeMs = PICKER_SNAPSHOT_REUSE_MS,
): { reused: Record<string, CustomerFinancialSnapshot>; missing: string[] } {
  const reused: Record<string, CustomerFinancialSnapshot> = {};
  const fresh = cached
    .filter((q) => q.data && !q.invalidated && now - q.updatedAt <= maxAgeMs)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  for (const id of ids) {
    for (const q of fresh) {
      const snap = q.data?.[id];
      if (snap) {
        reused[id] = snap;
        break;
      }
    }
  }
  return { reused, missing: ids.filter((id) => !reused[id]) };
}
