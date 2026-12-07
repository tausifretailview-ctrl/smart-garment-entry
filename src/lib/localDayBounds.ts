import { format } from "date-fns";

/**
 * Local calendar yyyy-MM-dd → UTC ISO start/end for timestamptz `sale_date` filters.
 * Avoids missing early-morning POS bills when DB stores UTC (e.g. 12:59 AM IST → prior UTC day).
 */
export function localDayStartUtcIso(ymd: string): string | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
}

export function localDayEndUtcIso(ymd: string): string | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
}

export function localDayBounds(startYmd: string, endYmd: string): {
  startIso: string;
  endIso: string;
} {
  const startIso = localDayStartUtcIso(startYmd) ?? `${startYmd}T00:00:00.000Z`;
  const endIso = localDayEndUtcIso(endYmd) ?? `${endYmd}T23:59:59.999Z`;
  return { startIso, endIso };
}

/** Inclusive calendar range for reports — swaps inverted start/end. */
export function normalizeYmdRange(startYmd: string, endYmd: string): { fromYmd: string; toYmd: string } {
  return startYmd <= endYmd ? { fromYmd: startYmd, toYmd: endYmd } : { fromYmd: endYmd, toYmd: startYmd };
}

/** Timestamptz bounds for `sales.sale_date` list queries (POS IST timestamps). */
export function salesReportTimestamptzBounds(startYmd: string, endYmd: string): {
  startIso: string;
  endIso: string;
  fromYmd: string;
  toYmd: string;
} {
  const { fromYmd, toYmd } = normalizeYmdRange(startYmd, endYmd);
  const { startIso, endIso } = localDayBounds(fromYmd, toYmd);
  return { startIso, endIso, fromYmd, toYmd };
}

/** Calendar yyyy-MM-dd for a sale row (browser local timezone). */
export function saleRowCalendarYmd(sale: {
  sale_date?: string | null;
  created_at?: string | null;
}): string {
  const raw = sale.sale_date || sale.created_at;
  if (!raw) return "";
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return "";
  return format(dt, "yyyy-MM-dd");
}

export function todayLocalYmd(): string {
  return format(new Date(), "yyyy-MM-dd");
}

/** Wall-clock "now" in Asia/Kolkata (same pattern as FY / sale-number logic). */
export function istNowDate(): Date {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
}

/** Business sale_date timestamptz — IST wall clock with +05:30 offset. */
export function saleDateIsoIst(): string {
  const d = istNowDate();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}+05:30`;
}

/**
 * Business sale_date timestamptz for a SPECIFIC calendar day (e.g. a backdated
 * POS invoice), keeping the current IST wall-clock time so intra-day ordering
 * stays natural. Same +05:30 string shape as `saleDateIsoIst()`.
 */
export function saleDateIsoIstForDay(day: Date): string {
  const now = istNowDate();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}+05:30`;
}

/** Ledger/voucher txn date — IST calendar day YYYY-MM-DD. */
export function istCalendarYmd(): string {
  const d = istNowDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Inclusive IST calendar-day bounds for timestamptz `sale_date` filters.
 * Prefer this over `localDayBounds` when the business day is defined as
 * Asia/Kolkata (Cashier/POS “Daily” write path uses IST sale_date).
 */
export function istDayBounds(ymd: string): { startIso: string; endIso: string } | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  return {
    startIso: `${ymd}T00:00:00.000+05:30`,
    endIso: `${ymd}T23:59:59.999+05:30`,
  };
}

/**
 * Start / end of an India calendar day for a timestamptz `sale_date` filter. A plain
 * "yyyy-MM-dd" compared with sale_date means 00:00 UTC = 5:30 am IST, so a report ending on that
 * day left out nearly all of its sales (review B23).
 */
export function saleDayStartIso(ymd: string): string {
  return istDayBounds(ymd)?.startIso ?? ymd;
}
export function saleDayEndIso(ymd: string): string {
  return istDayBounds(ymd)?.endIso ?? ymd;
}

/*
 * DATA CHECK (review before any correction — shifts which day revenue counts on):
 * SELECT id, sale_number, sale_date, created_at,
 *   (sale_date AT TIME ZONE 'Asia/Kolkata')::date AS sale_date_ist,
 *   (created_at AT TIME ZONE 'Asia/Kolkata')::date AS created_ist
 * FROM sales
 * WHERE deleted_at IS NULL
 *   AND sale_type = 'pos'
 *   AND (sale_date AT TIME ZONE 'Asia/Kolkata')::date
 *       <> (created_at AT TIME ZONE 'Asia/Kolkata')::date
 *   AND EXTRACT(HOUR FROM created_at AT TIME ZONE 'Asia/Kolkata') < 5.5;
 */

const IST_DISPLAY_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** Display sale/invoice timestamps in IST (Asia/Kolkata). */
export function formatTimestampIST(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "";
  return IST_DISPLAY_FORMATTER.format(d);
}
