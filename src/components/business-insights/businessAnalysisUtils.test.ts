/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import {
  buildSalesTrend,
  comparisonRange,
  fillMonths,
  matchPreset,
  presetRange,
  shortINR,
  trendPointRange,
  weekdayAverages,
} from "./businessAnalysisUtils";
import { groupContacts } from "./CustomerGroupDialog";
import { parseBusinessOverview, parseCustomerAnalysis } from "@/lib/data/businessAnalysisData";

const now = new Date(2026, 11, 22, 15, 0); // Tuesday 22 Dec 2026
const dec = { startDate: "2026-12-01", endDate: "2026-12-22" };

describe("business analysis periods", () => {
  it("period buttons give the right dates and light up for them", () => {
    expect(presetRange("today", now)).toEqual({ startDate: "2026-12-22", endDate: "2026-12-22" });
    expect(presetRange("week", now).startDate).toBe("2026-12-21");
    expect(presetRange("month", now)).toEqual(dec);
    expect(matchPreset(dec, now)).toBe("month");
    expect(matchPreset({ startDate: "2026-12-02", endDate: "2026-12-22" }, now)).toBeNull();
  });

  it("compares with the same dates last year, or the days just before", () => {
    expect(comparisonRange(dec, true)).toEqual({ startDate: "2025-12-01", endDate: "2025-12-22" });
    expect(comparisonRange(dec, false)).toEqual({ startDate: "2026-11-09", endDate: "2026-11-30" });
    expect(comparisonRange({ startDate: "2028-02-29", endDate: "2028-02-29" }, true).endDate).toBe("2027-02-28");
  });
});

describe("sales trend", () => {
  it("has one point per day, 0 on a day without a bill, next to the compared day", () => {
    const t = buildSalesTrend(dec, comparisonRange(dec, true), [{ day: "2026-12-02", sales: 500 }], [{ day: "2025-12-02", sales: 400 }]);
    expect(t).toHaveLength(22);
    expect(t[0]).toMatchObject({ current: 0, compare: 0 });
    expect(t[1]).toMatchObject({ key: "2026-12-02", label: "2 Dec", current: 500, compare: 400 });
  });

  it("goes by month for a long period, and a clicked month stays inside the period", () => {
    const fy = { startDate: "2026-04-01", endDate: "2026-12-22" };
    const t = buildSalesTrend(
      fy,
      comparisonRange(fy, true),
      [{ day: "2026-04-01", sales: 1 }, { day: "2026-04-30", sales: 2 }, { day: "2026-12-05", sales: 9 }],
      [{ day: "2025-12-05", sales: 7 }],
    );
    expect(t.map((p) => p.key)).toHaveLength(9);
    expect(t[0].current).toBe(3);
    expect(t[8]).toMatchObject({ current: 9, compare: 7 });
    expect(trendPointRange("2026-12", fy)).toEqual({ startDate: "2026-12-01", endDate: "2026-12-22" });
    expect(trendPointRange("2026-12-05", fy)).toEqual({ startDate: "2026-12-05", endDate: "2026-12-05" });
  });

  it("weekday bars are averages, so a weekday that comes more often is not favoured", () => {
    // 1 to 8 Dec 2026: Tuesday comes twice.
    const w = weekdayAverages({ startDate: "2026-12-01", endDate: "2026-12-08" }, [
      { day: "2026-12-01", sales: 100 },
      { day: "2026-12-08", sales: 300 },
      { day: "2026-12-02", sales: 200 },
    ]);
    expect(w[1]).toEqual({ label: "Tue", average: 200 });
    expect(w[2]).toEqual({ label: "Wed", average: 200 });
  });
});

it("months without a bill are shown as 0", () => {
  const m = fillMonths([
    { month: "2026-10-01", customers: 5, newCustomers: 2 },
    { month: "2026-12-01", customers: 1, newCustomers: 1 },
  ]);
  expect(m).toEqual([
    { label: "Oct 26", repeat: 3, fresh: 2, total: 5 },
    { label: "Nov 26", repeat: 0, fresh: 0, total: 0 },
    { label: "Dec 26", repeat: 0, fresh: 1, total: 1 },
  ]);
});

it("short rupees", () => {
  expect([950, 12400, 342000, 12000000, -5000].map(shortINR)).toEqual(["₹950", "₹12.4K", "₹3.42\u00a0L", "₹1.20\u00a0Cr", "-₹5.0K"]);
});

it("one WhatsApp contact per valid mobile number", () => {
  const m = (name: string, phone: string | null) => ({
    customerId: name, name, phone, area: null, bills12m: 1, sales12m: 1, salesAll: 1, lastDay: null,
  });
  expect(groupContacts([m("A", "98765 43210"), m("B", "+91 9876543210"), m("C", "123"), m("—", "9876500000"), m("D", null)])).toEqual([
    { phone: "919876543210", name: "A" },
    { phone: "919876500000", name: null },
  ]);
});

it("keeps 'not allowed' apart from 0 and survives an empty answer", () => {
  const o = parseBusinessOverview({ can_view_profit: false, attention: { dead_value: null, no_rate: 0 }, categories: [{ name: "Kurti", sales: "10", margin_pct: null }] });
  expect(o.attention.deadValue).toBeNull();
  expect(o.attention.noRate).toBe(0);
  expect(o.categories[0]).toEqual({ name: "Kurti", sales: 10, marginPct: null });
  expect(parseCustomerAnalysis(null).groups.lost.customers).toBe(0);
});
