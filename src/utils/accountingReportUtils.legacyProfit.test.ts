import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Review B23 (Dec 2026): the old Profit & Loss / Net Profit and Sales Analytics were short for
 * long or busy periods: reads stopped at the server's 1,000 rows, and a plain end date on the
 * sale_date timestamp meant 5:30 am of that day.
 */
type Filter = [string, string, unknown];
type Read = { table: string; filters: Filter[]; range?: [number, number] };
const reads: Read[] = [];
let rows: Record<string, Array<Record<string, unknown>>> = {};

function query(table: string) {
  const read: Read = { table, filters: [] };
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "order", "not"]) chain[op] = () => chain;
  for (const op of ["eq", "gt", "gte", "lte", "is", "in"]) chain[op] = (c: string, v: unknown) => (read.filters.push([op, c, v]), chain);
  chain.range = async (from: number, to: number) => {
    read.range = [from, to];
    reads.push(read);
    return { data: (rows[table] ?? []).slice(from, to + 1), error: null };
  };
  chain.then = (ok: (r: unknown) => unknown) => {
    reads.push(read);
    return Promise.resolve({ data: rows[table] ?? [], error: null }).then(ok);
  };
  return chain;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => query(t),
    rpc: async (name: string) => (name === "get_stock_value" ? { data: 0, error: null } : { data: {}, error: null }),
  },
}));

import { calculateNetProfitSummary, calculateStockValueAtDate, fetchEmployeeSalaryTotal } from "./accountingReportUtils";
import { saleDayEndIso, saleDayStartIso } from "@/lib/localDayBounds";

const many = (n: number, make: (i: number) => Record<string, unknown>) => Array.from({ length: n }, (_, i) => make(i));
const noTransfers = { in: [], out: [] };

beforeEach(() => {
  reads.length = 0;
  rows = {};
});

describe("India days on sale_date", () => {
  it("a day runs 00:00 to 23:59:59 India time", () => {
    expect(saleDayStartIso("2026-04-01")).toBe("2026-04-01T00:00:00.000+05:30");
    expect(saleDayEndIso("2026-04-30")).toBe("2026-04-30T23:59:59.999+05:30");
  });
});

describe("stock on a date (opening / closing stock)", () => {
  it("reads every line after the date, not the first 1,000", async () => {
    rows.sales = many(1, () => ({ id: "s1" }));
    rows.sale_items = many(2500, (i) => ({ id: `i${i}`, quantity: 1, variant_id: "v1" }));
    rows.product_variants = [{ id: "v1", pur_price: 10 }];
    rows.purchase_items = many(1200, (i) => ({ id: `p${i}`, qty: 1, pur_price: 1 }));
    // Today's stock 0 − purchases after (1,200) + cost of sales after (2,500 × 10) = 23,800.
    await expect(calculateStockValueAtDate("org-1", "2026-03-31", noTransfers)).resolves.toBe(23800);
  });

  it("the day's own sales are not 'after' the day", async () => {
    await calculateStockValueAtDate("org-1", "2026-03-31", noTransfers);
    const sales = reads.find((r) => r.table === "sales");
    expect(sales?.filters).toContainEqual(["gt", "sale_date", "2026-03-31T23:59:59.999+05:30"]);
  });
});

describe("old Net Profit", () => {
  it("takes the cost of every bill of the period, on India days, cancelled bills left out", async () => {
    await calculateNetProfitSummary("org-1", "2026-04-01", "2026-04-30");
    const sales = reads.find((r) => r.table === "sales");
    expect(sales?.filters).toEqual(
      expect.arrayContaining([
        ["gte", "sale_date", "2026-04-01T00:00:00.000+05:30"],
        ["lte", "sale_date", "2026-04-30T23:59:59.999+05:30"],
        ["eq", "is_cancelled", false],
      ]),
    );
    expect(sales?.range).toEqual([0, 999]);
  });

  it("adds every salary payment, past 1,000", async () => {
    rows.voucher_entries = many(1500, (i) => ({ id: `v${i}`, total_amount: 2 }));
    await expect(fetchEmployeeSalaryTotal("org-1", { fromDate: "2026-04-01", toDate: "2026-04-30" })).resolves.toBe(3000);
  });
});

describe("SQL 164", () => {
  const sql = readFileSync("supabase/migrations/20270816120100_legacy_profit_ist_sale_day.sql", "utf8");
  it("both server totals count the whole India day, end day included", () => {
    expect(sql.match(/sale_date >= \(p_from_date::timestamp AT TIME ZONE 'Asia\/Kolkata'\)/g)).toHaveLength(2);
    expect(sql.match(/sale_date < \(\(p_to_date \+ 1\)::timestamp AT TIME ZONE 'Asia\/Kolkata'\)/g)).toHaveLength(2);
    expect(sql).not.toMatch(/sale_date <= p_to_date/);
    // Date columns stay as they were.
    expect(sql).toContain("AND return_date >= p_from_date AND return_date <= p_to_date");
  });
});

describe("Sales Analytics and the phone Profit & Loss", () => {
  it("read every bill page by page, on India days", () => {
    const page = readFileSync("src/pages/SalesAnalyticsDashboard.tsx", "utf8");
    expect(page.match(/fetchAllRows\(/g)?.length).toBe(3);
    expect(page).not.toMatch(/T23:59:59`/);
    const phone = readFileSync("src/components/mobile/OwnerReportDetail.tsx", "utf8");
    const pnl = phone.slice(phone.indexOf("const ProfitLossReport"), phone.indexOf("if (isLoading)", phone.indexOf("const ProfitLossReport")));
    expect(pnl.match(/fetchAllRows\(/g)?.length).toBe(2);
  });
});

describe("SQL 164 keeps the shop check", () => {
  it("only users of the shop can read its totals", () => {
    const sql = readFileSync("supabase/migrations/20270816120100_legacy_profit_ist_sale_day.sql", "utf8");
    expect(sql.match(/PERFORM public\._assert_org_access\(p_org_id\);/g)).toHaveLength(2);
  });
});
