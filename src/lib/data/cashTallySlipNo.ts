/**
 * "No." on the cash tally slip: a running count per shop, with no new column or sequence.
 *  - Day close: the number of closed days up to this date (the next number while the day is open).
 *  - Shift: the number of closed shifts up to this one (the next number while it is open).
 * Null when it cannot be read (the slip then prints without a number).
 */
type CountResult = PromiseLike<{ count: number | null; error: unknown }>;
type CountQuery = {
  eq: (c: string, v: unknown) => CountQuery;
  lte: (c: string, v: unknown) => CountQuery;
} & CountResult;
export type SlipNoDb = {
  from: (t: string) => { select: (cols: string, opts: { count: "exact"; head: true }) => CountQuery };
};

export async function fetchDayCloseSlipNo(db: SlipNoDb, orgId: string, date: string, dayClosed: boolean): Promise<number | null> {
  try {
    const { count, error } = await db
      .from("daily_tally_snapshot")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .lte("tally_date", date);
    if (error || count == null) return null;
    return dayClosed ? Math.max(1, count) : count + 1;
  } catch {
    return null;
  }
}

export async function fetchShiftSlipNo(db: SlipNoDb, orgId: string, closedAt: string | null): Promise<number | null> {
  try {
    const { count, error } = await db
      .from("pos_shifts")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("status", "closed")
      .lte("closed_at", closedAt ?? new Date().toISOString());
    if (error || count == null) return null;
    return closedAt ? Math.max(1, count) : count + 1;
  } catch {
    return null;
  }
}
