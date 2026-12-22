import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth, startOfWeek, subYears } from "date-fns";
import { getIndiaFinancialYear } from "@/utils/accountingReportUtils";
import { periodLengthDays, previousPeriod, type PeriodRange } from "@/components/business-insights/executiveSummaryUtils";
import type { CustomerGroupKey, DaySales } from "@/lib/data/businessAnalysisData";

export type PeriodPreset = "today" | "week" | "month" | "fy";

export const PERIOD_PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "fy", label: "This FY" },
];

const ymd = (d: Date) => format(d, "yyyy-MM-dd");

export function presetRange(preset: PeriodPreset, now = new Date()): PeriodRange {
  const endDate = ymd(now);
  if (preset === "today") return { startDate: endDate, endDate };
  if (preset === "week") return { startDate: ymd(startOfWeek(now, { weekStartsOn: 1 })), endDate };
  if (preset === "month") return { startDate: ymd(startOfMonth(now)), endDate };
  return { startDate: getIndiaFinancialYear(0).fromDate, endDate };
}

/** Which period button matches the dates on screen; null = custom dates. */
export function matchPreset(range: PeriodRange, now = new Date()): PeriodPreset | null {
  // On the 1st (or a Monday) several buttons mean the same dates: the longest one wins except Today.
  for (const id of ["today", "month", "week", "fy"] as const) {
    const p = presetRange(id, now);
    if (p.startDate === range.startDate && p.endDate === range.endDate) return id;
  }
  return null;
}

/** Same dates last year, or the equal-length period just before. */
export function comparisonRange(range: PeriodRange, withLastYear: boolean): PeriodRange {
  if (!withLastYear) return previousPeriod(range);
  return {
    startDate: ymd(subYears(parseISO(range.startDate), 1)),
    endDate: ymd(subYears(parseISO(range.endDate), 1)),
  };
}

export type TrendPoint = { key: string; label: string; current: number; compare: number };

/** Up to this many days the chart has a point per day, above it one per month. */
const MAX_DAILY_POINTS = 62;

export function isMonthlyTrend(range: PeriodRange): boolean {
  return periodLengthDays(range) > MAX_DAILY_POINTS;
}

/** Both periods on one axis: day 1 with day 1 (or month 1 with month 1). Days without a bill are 0. */
export function buildSalesTrend(
  range: PeriodRange,
  compare: PeriodRange,
  daily: DaySales[],
  compareDaily: DaySales[],
): TrendPoint[] {
  const cur = new Map(daily.map((d) => [d.day, d.sales]));
  const prv = new Map(compareDaily.map((d) => [d.day, d.sales]));
  const start = parseISO(range.startDate);
  const cStart = parseISO(compare.startDate);
  const out: TrendPoint[] = [];

  if (isMonthlyTrend(range)) {
    const byMonth = (m: Map<string, number>) => {
      const t = new Map<string, number>();
      for (const [day, v] of m) t.set(day.slice(0, 7), (t.get(day.slice(0, 7)) ?? 0) + v);
      return t;
    };
    const a = byMonth(cur);
    const b = byMonth(prv);
    const last = startOfMonth(parseISO(range.endDate));
    for (let i = 0; addMonths(startOfMonth(start), i) <= last; i += 1) {
      const m = addMonths(startOfMonth(start), i);
      const c = addMonths(startOfMonth(cStart), i);
      out.push({
        key: format(m, "yyyy-MM"),
        label: format(m, "MMM yy"),
        current: a.get(format(m, "yyyy-MM")) ?? 0,
        compare: b.get(format(c, "yyyy-MM")) ?? 0,
      });
    }
    return out;
  }

  for (let i = 0; i < periodLengthDays(range); i += 1) {
    const d = addDays(start, i);
    out.push({
      key: ymd(d),
      label: format(d, "d MMM"),
      current: cur.get(ymd(d)) ?? 0,
      compare: prv.get(ymd(addDays(cStart, i))) ?? 0,
    });
  }
  return out;
}

/** The dates a trend point stands for, kept inside the chosen period. */
export function trendPointRange(key: string, range: PeriodRange): PeriodRange {
  if (key.length > 7) return { startDate: key, endDate: key };
  const first = parseISO(`${key}-01`);
  const from = ymd(first);
  const to = ymd(endOfMonth(first));
  return {
    startDate: from < range.startDate ? range.startDate : from,
    endDate: to > range.endDate ? range.endDate : to,
  };
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * Average sale of each weekday. An average and not a total: 1 to 22 December has four Tuesdays
 * and three Wednesdays, so totals would favour some days. Days without a bill count as 0.
 */
export function weekdayAverages(range: PeriodRange, daily: DaySales[]): { label: string; average: number }[] {
  const totals = WEEKDAYS.map(() => ({ sum: 0, days: 0 }));
  const byDay = new Map(daily.map((d) => [d.day, d.sales]));
  const start = parseISO(range.startDate);
  for (let i = 0; i < periodLengthDays(range); i += 1) {
    const d = addDays(start, i);
    const slot = totals[(d.getDay() + 6) % 7];
    slot.days += 1;
    slot.sum += byDay.get(ymd(d)) ?? 0;
  }
  return totals.map((t, i) => ({ label: WEEKDAYS[i], average: t.days ? t.sum / t.days : 0 }));
}

/** Months from first to last, with months without a bill as 0. */
export function fillMonths(
  months: { month: string; customers: number; newCustomers: number }[],
): { label: string; repeat: number; fresh: number; total: number }[] {
  if (months.length === 0) return [];
  const byKey = new Map(months.map((m) => [m.month.slice(0, 7), m]));
  const keys = [...byKey.keys()].sort();
  const out = [];
  for (let d = parseISO(`${keys[0]}-01`); format(d, "yyyy-MM") <= keys[keys.length - 1]; d = addMonths(d, 1)) {
    const m = byKey.get(format(d, "yyyy-MM"));
    const total = m?.customers ?? 0;
    const fresh = m?.newCustomers ?? 0;
    out.push({ label: format(d, "MMM yy"), repeat: total - fresh, fresh, total });
  }
  return out;
}

/** Short rupees for charts and tiles: ₹950, ₹12.4K, ₹3.42 L, ₹1.20 Cr. */
export function shortINR(value: number): string {
  const v = Number.isFinite(value) ? value : 0;
  const a = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)}\u00a0Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)}\u00a0L`;
  if (a >= 1e3) return `${sign}₹${(a / 1e3).toFixed(1)}K`;
  return `${sign}₹${Math.round(a)}`;
}

export const CUSTOMER_GROUPS: Record<
  CustomerGroupKey,
  { label: string; rule: string; accent: string; text: string; action: string }
> = {
  champion: {
    label: "Champions",
    rule: "Bought in last 30 days, 5+ bills, top 20% by spend",
    accent: "border-t-teal-600",
    text: "text-teal-700",
    action: "WhatsApp offer",
  },
  loyal: {
    label: "Loyal",
    rule: "3+ bills in a year, last bill within 60 days",
    accent: "border-t-teal-400",
    text: "text-teal-700",
    action: "WhatsApp offer",
  },
  new: {
    label: "New",
    rule: "First ever bill in the last 30 days",
    accent: "border-t-indigo-500",
    text: "text-indigo-700",
    action: "WhatsApp welcome",
  },
  at_risk: {
    label: "At risk",
    rule: "3+ bills in a year, no bill for 61 to 120 days",
    accent: "border-t-amber-500",
    text: "text-amber-700",
    action: "“We miss you” offer",
  },
  lost: {
    label: "Lost",
    rule: "No bill for more than 120 days",
    accent: "border-t-red-600",
    text: "text-red-700",
    action: "Festival offer",
  },
  occasional: {
    label: "Occasional",
    rule: "1 or 2 bills in a year, last one within 120 days",
    accent: "border-t-slate-400",
    text: "text-slate-700",
    action: "WhatsApp offer",
  },
};
