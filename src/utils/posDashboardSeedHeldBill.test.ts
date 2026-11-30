import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  buildPosDashboardListKey,
  posDashboardTodayRollover,
  posReconcileRowsSignature,
  seedPosDashboardCacheWithSale,
} from "./posDashboardSales";

/**
 * A held bill completed in POS keeps its row id. The dashboard cache already lists it (tagged
 * Hold, Hold/ number); the post-save seed used to skip a row it already had, so the completed
 * bill kept showing Hold until the deferred refetch ran.
 */
const ORG = "org-1";
const today = new Date().toISOString().slice(0, 10);
// The dashboard's own key (built the same way the POS Dashboard builds it).
const keyParts = {
  organizationId: ORG, search: "", period: "daily", startDate: today, endDate: today,
  paymentMethod: "all", paymentStatus: [] as string[], saleType: "all", refund: "all", creditNote: "all",
  user: "all", salesman: [] as string[], cancel: "active", page: 1, pageSize: 50,
};
const listKey = [...buildPosDashboardListKey(keyParts)];
const summaryKey = ["pos-dashboard-sales", ORG, "summary", "", "daily", today, today];

function setup() {
  const qc = new QueryClient();
  qc.setQueryData(listKey, {
    sales: [
      { id: "s-held", sale_number: "Hold/26-27/7", payment_status: "hold", net_amount: 500, sale_date: today, customers: { id: "c1" } },
      { id: "s-other", sale_number: "POS/26-27/40", payment_status: "completed", net_amount: 100, sale_date: today },
    ],
    totalCount: 2,
    creditNoteUsage: {},
  });
  qc.setQueryData(summaryKey, {
    totalBills: 2, totalQty: 3, totalAmount: 600, netSale: 600, completedCount: 1, completedAmount: 100,
    pendingCount: 1, pendingAmount: 500, totalCash: 100, totalCard: 0, totalUpi: 0,
    cashBillCount: 1, cardBillCount: 0, upiBillCount: 0,
  });
  return qc;
}

const completed = {
  id: "s-held",
  sale_number: "POS/26-27/41",
  sale_date: today,
  sale_type: "pos",
  payment_status: "completed",
  payment_method: "cash",
  net_amount: 500,
  paid_amount: 500,
  cash_amount: 500,
} as unknown as Parameters<typeof seedPosDashboardCacheWithSale>[2];

describe("seedPosDashboardCacheWithSale: a bill already listed", () => {
  it("replaces the cached Hold row with the completed bill, same place, no extra row", () => {
    const qc = setup();
    seedPosDashboardCacheWithSale(qc, ORG, completed, { isNewBill: false });
    const data = qc.getQueryData(listKey) as { sales: Array<Record<string, unknown>>; totalCount: number };
    expect(data.sales).toHaveLength(2);
    expect(data.totalCount).toBe(2);
    expect(data.sales[0]).toMatchObject({ id: "s-held", sale_number: "POS/26-27/41", payment_status: "completed" });
    expect(data.sales[0].customers).toEqual({ id: "c1" });
    expect(data.sales[1].id).toBe("s-other");
  });

  it("does not count an existing bill again in the summary tiles", () => {
    const qc = setup();
    seedPosDashboardCacheWithSale(qc, ORG, completed, { isNewBill: false });
    expect((qc.getQueryData(summaryKey) as { totalBills: number }).totalBills).toBe(2);
  });

  it("a new bill is still added on top and counted", () => {
    const qc = setup();
    seedPosDashboardCacheWithSale(qc, ORG, { ...completed, id: "s-new", sale_number: "POS/26-27/42" });
    const data = qc.getQueryData(listKey) as { sales: Array<{ id: string }>; totalCount: number };
    expect(data.sales.map((s) => s.id)).toEqual(["s-new", "s-held", "s-other"]);
    expect(data.totalCount).toBe(3);
    expect((qc.getQueryData(summaryKey) as { totalBills: number }).totalBills).toBe(3);
  });
});

describe("POS Dashboard: a saved bill reaches the list without Refresh (Patel R Choice, Nov 2026)", () => {
  it("the dashboard's real key (salesman filter slot included) is seeded with a new bill", () => {
    const qc = setup();
    expect(listKey).toHaveLength(16);
    seedPosDashboardCacheWithSale(qc, ORG, { ...completed, id: "s-new", sale_number: "POS/26-27/42" });
    expect((qc.getQueryData(listKey) as { sales: Array<{ id: string }> }).sales[0].id).toBe("s-new");
  });

  it("a filtered list or a later page is not seeded (the reload decides)", () => {
    const qc = setup();
    const upiOnly = [...buildPosDashboardListKey({ ...keyParts, paymentMethod: "upi" })];
    const page2 = [...buildPosDashboardListKey({ ...keyParts, page: 2 })];
    for (const key of [upiOnly, page2]) qc.setQueryData(key, { sales: [], totalCount: 0, creditNoteUsage: {} });
    seedPosDashboardCacheWithSale(qc, ORG, { ...completed, id: "s-new", sale_number: "POS/26-27/42" });
    expect((qc.getQueryData(upiOnly) as { sales: unknown[] }).sales).toHaveLength(0);
    expect((qc.getQueryData(page2) as { sales: unknown[] }).sales).toHaveLength(0);
  });

  it("the first visit after a save opens on the dashboard's own key", () => {
    const qc = new QueryClient();
    seedPosDashboardCacheWithSale(qc, ORG, { ...completed, id: "s-new", sale_number: "POS/26-27/42" });
    const seeded = qc.getQueryCache().findAll({ queryKey: ["pos-dashboard-sales", ORG] });
    expect(seeded.some((q) => q.queryKey.length === 16 && (q.state.data as { sales: Array<{ id: string }> }).sales[0]?.id === "s-new")).toBe(true);
  });

  it("an edited or re-tendered bill (same id) changes the settled rows' key", () => {
    const before = posReconcileRowsSignature([{ id: "s2", net_amount: 2070, paid_amount: 2070, cash_amount: 50, upi_amount: 2020 }]);
    const after = posReconcileRowsSignature([{ id: "s2", net_amount: 2070, paid_amount: 2070, cash_amount: 2020, upi_amount: 50 }]);
    expect(before).not.toBe(after);
    expect(posReconcileRowsSignature([{ id: "s2", cash_amount: 50 }])).toBe(posReconcileRowsSignature([{ id: "s2", cash_amount: 50 }]));
    expect(posReconcileRowsSignature([])).toBe("");
  });

  it("a daily dashboard left open past midnight moves to the new day; a picked day stays", () => {
    const base = { period: "daily", followedToday: "2026-11-30", today: "2026-12-01" };
    expect(posDashboardTodayRollover({ ...base, startDate: "2026-11-30", endDate: "2026-11-30" })).toBe("2026-12-01");
    expect(posDashboardTodayRollover({ ...base, startDate: "2026-11-28", endDate: "2026-11-28" })).toBeNull();
    expect(posDashboardTodayRollover({ ...base, period: "monthly", startDate: "2026-11-30", endDate: "2026-11-30" })).toBeNull();
    expect(posDashboardTodayRollover({ ...base, today: "2026-11-30", startDate: "2026-11-30", endDate: "2026-11-30" })).toBeNull();
  });
});
