/**
 * POS "Close day" (Settings → POS, off by default; Patel R Choice, Nov 2026).
 *
 * When Account Tally closes a day ("Close the day"), that day's accounts are done: POS bills made
 * afterwards are dated the next open day instead. Settings → POS shows the closed day and, for an
 * emergency, "Bill today anyway" (today only: it lapses at midnight by itself).
 *
 * A day counts as closed when its daily_tally_snapshot carries Account Tally's close
 * (denomination_data.accountTally.closedAt). The POS Cash Tally pop-up's Save does not close a day.
 * No SQL needed.
 */
import { parseAccountTallyData } from "@/utils/accountTally";
import { istDayBounds } from "@/lib/localDayBounds";

export type PosDayCloseSettings = {
  pos_close_day_enabled?: boolean;
  /** yyyy-MM-dd: bill on this (closed) day anyway. Only honoured on that same day. */
  pos_close_day_override_date?: string | null;
};

export function posCloseDayEnabled(saleSettings: PosDayCloseSettings | null | undefined): boolean {
  return saleSettings?.pos_close_day_enabled === true;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** yyyy-MM-dd + n days (calendar arithmetic, no time zone involved). */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, (m || 1) - 1, d || 1) + days * 86_400_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export type SnapshotRow = { tally_date: string; denomination_data: unknown };

/** Days (yyyy-MM-dd) closed with Account Tally's "Close the day". */
export function closedDaysFromSnapshots(rows: ReadonlyArray<SnapshotRow> | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const r of rows ?? []) {
    if (!r?.tally_date) continue;
    const meta = parseAccountTallyData(r.denomination_data).meta;
    if (meta?.closedAt) out.add(String(r.tally_date).slice(0, 10));
  }
  return out;
}

/**
 * The day new POS bills are dated: today, or the first day after it that is not closed.
 * `null` when bills stay on today (feature off, today open, or the emergency override for today).
 */
export function posBillDayAfterClose(
  saleSettings: PosDayCloseSettings | null | undefined,
  todayYmd: string,
  closedDays: ReadonlySet<string>,
): string | null {
  if (!posCloseDayEnabled(saleSettings)) return null;
  if (saleSettings?.pos_close_day_override_date === todayYmd) return null;
  if (!closedDays.has(todayYmd)) return null;
  let day = addDaysYmd(todayYmd, 1);
  for (let i = 0; i < 7 && closedDays.has(day); i++) day = addDaysYmd(day, 1);
  return day;
}

type Query = PromiseLike<{ data: unknown; error: unknown }>;
export type DayCloseDb = {
  from: (t: string) => {
    select: (cols: string) => { eq: (c: string, v: string) => { gte: (c: string, v: string) => Query } };
  };
};

/** Closed days from today on (a closed today, and any later day closed ahead). */
export async function fetchClosedDaysFrom(db: DayCloseDb, orgId: string, fromYmd: string): Promise<Set<string>> {
  const { data, error } = await db
    .from("daily_tally_snapshot")
    .select("tally_date, denomination_data")
    .eq("organization_id", orgId)
    .gte("tally_date", fromYmd);
  if (error) return new Set();
  return closedDaysFromSnapshots(data as SnapshotRow[]);
}

/** "01 Dec 2026" for a yyyy-MM-dd. */
export function formatBillDay(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${pad(d)} ${months[(m || 1) - 1]} ${y}`;
}

/** yyyy-MM-dd → a local Date at midnight of that day (what the POS date picker holds). */
export function dateFromYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/**
 * "Close day pending" (Dec 2026, Patel R Choice): a past day that was billed on but never closed
 * in Account Tally. POS and Account Tally show it the next day so it can still be closed.
 *
 * Only days after the shop's first close (in the last 30 days) count, so switching the feature
 * on does not flag every old day, and days without bills (Sunday, holiday) are never pending.
 */
export const PENDING_CLOSE_LOOKBACK_DAYS = 7;
const PENDING_CLOSE_HISTORY_DAYS = 30;

/** Days before today, oldest first, that are not closed and fall on or after the first close. */
export function pendingCloseCandidates(todayYmd: string, closedDays: ReadonlySet<string>): string[] {
  if (closedDays.size === 0) return [];
  const firstClosed = [...closedDays].sort()[0];
  const out: string[] = [];
  for (let i = PENDING_CLOSE_LOOKBACK_DAYS; i >= 1; i--) {
    const day = addDaysYmd(todayYmd, -i);
    if (day < firstClosed || closedDays.has(day)) continue;
    out.push(day);
  }
  return out;
}

type PendingCloseQuery = PromiseLike<{ data?: unknown; count?: number | null; error: unknown }> & {
  eq: (c: string, v: string | boolean) => PendingCloseQuery;
  is: (c: string, v: null) => PendingCloseQuery;
  gte: (c: string, v: string) => PendingCloseQuery;
  lte: (c: string, v: string) => PendingCloseQuery;
  lt: (c: string, v: string) => PendingCloseQuery;
};
export type PendingCloseDb = {
  from: (t: string) => {
    select: (cols: string, opts?: { count?: "exact"; head?: boolean }) => PendingCloseQuery;
  };
};

/** Account Tally path that opens on a given (pending) day. */
export const accountTallyPathForDay = (ymd: string) => `/account-tally?date=${ymd}`;

/**
 * Past days (oldest first) billed on but not closed in Account Tally: at most the last
 * {@link PENDING_CLOSE_LOOKBACK_DAYS} days. A failed read shows nothing pending.
 */
export async function fetchPendingCloseDays(db: PendingCloseDb, orgId: string, todayYmd: string): Promise<string[]> {
  try {
    const { data, error } = await db
      .from("daily_tally_snapshot")
      .select("tally_date, denomination_data")
      .eq("organization_id", orgId)
      .gte("tally_date", addDaysYmd(todayYmd, -PENDING_CLOSE_HISTORY_DAYS))
      .lt("tally_date", todayYmd);
    if (error) return [];
    const candidates = pendingCloseCandidates(todayYmd, closedDaysFromSnapshots(data as SnapshotRow[]));
    if (candidates.length === 0) return [];
    const billed = await Promise.all(
      candidates.map(async (day) => {
        const bounds = istDayBounds(day);
        if (!bounds) return false;
        const { startIso, endIso } = bounds;
        const { count, error: countError } = await db
          .from("sales")
          .select("id", { count: "exact", head: true })
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .eq("is_cancelled", false)
          .gte("sale_date", startIso)
          .lte("sale_date", endIso);
        return !countError && (count ?? 0) > 0;
      }),
    );
    return candidates.filter((_, i) => billed[i]);
  } catch {
    return [];
  }
}
