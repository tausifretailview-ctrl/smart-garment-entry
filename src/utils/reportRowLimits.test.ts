import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Code review 6 Dec 2026, items A3 / A4: balances and reports worked out from the first 1,000
 * rows only (the server gives 1,000 rows per request and drops the rest without an error), and
 * "to date" filters on sale_date that ended at 5:30 am of the last day.
 */

type Row = Record<string, unknown>;

/** A stand-in for the database client that, like the server, never gives more than 1,000 rows. */
function cappedClient(tables: Record<string, Row[]>) {
  const requests: { table: string; from: number; to: number }[] = [];
  const filters: { table: string; op: string; column: string; value: unknown }[] = [];
  const from = (table: string) => {
    let rows = [...(tables[table] || [])];
    const builder: Record<string, unknown> = {};
    for (const op of ["select", "is", "in", "or", "order", "not", "neq"]) builder[op] = () => builder;
    builder.eq = (column: string, value: unknown) => {
      filters.push({ table, op: "eq", column, value });
      if (rows.some((r) => column in r)) rows = rows.filter((r) => r[column] === value);
      return builder;
    };
    for (const op of ["gte", "lte", "lt"]) {
      builder[op] = (column: string, value: unknown) => {
        filters.push({ table, op, column, value });
        return builder;
      };
    }
    builder.range = (start: number, end: number) => {
      requests.push({ table, from: start, to: end });
      return Promise.resolve({ data: rows.slice(start, Math.min(end + 1, start + 1000)), error: null });
    };
    builder.then = (resolve: (v: unknown) => unknown) => resolve({ data: rows.slice(0, 1000), error: null });
    return builder;
  };
  return { client: { from }, requests, filters };
}

const hoisted = vi.hoisted(() => ({ from: (_table: string): unknown => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => hoisted.from(table) },
}));

describe("supplier balances use every purchase bill and payment", () => {
  it("counts 1,500 bills and 1,200 payments, not the first 1,000 of each", async () => {
    const { fetchSupplierBalanceSnapshotsForOrg } = await import("@/utils/supplierBalanceUtils");
    const bills = Array.from({ length: 1500 }, (_, i) => ({
      id: `bill-${i}`,
      supplier_id: "sup-1",
      net_amount: 100,
      paid_amount: 0,
      software_bill_no: `PB/${i}`,
      supplier_invoice_no: null,
    }));
    const payments = Array.from({ length: 1200 }, (_, i) => ({
      id: `pay-${i}`,
      voucher_type: "payment",
      reference_id: "sup-1",
      total_amount: 10,
      discount_amount: 0,
      description: "On account",
    }));
    const { client, requests } = cappedClient({
      suppliers: [{ id: "sup-1", opening_balance: 0 }],
      purchase_bills: bills,
      voucher_entries: payments,
      purchase_returns: [],
    });
    const map = await fetchSupplierBalanceSnapshotsForOrg(client as never, "org-1");
    // 1,500 x 100 billed, 1,200 x 10 paid on account.
    expect(map.get("sup-1")?.balance).toBe(150_000 - 12_000);
    expect(requests.filter((r) => r.table === "purchase_bills").map((r) => r.from)).toEqual([0, 1000]);
  });
});

describe("Payments Dashboard tiles use every bill of the period", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("adds up 2,300 bills and takes the whole last day", async () => {
    const sales = Array.from({ length: 2300 }, (_, i) => ({
      id: `s-${i}`,
      net_amount: 100,
      paid_amount: i % 2 === 0 ? 100 : 40,
      payment_status: i % 2 === 0 ? "completed" : "partial",
    }));
    const { client, filters } = cappedClient({ sales });
    hoisted.from = client.from;
    const { fetchPaymentsDashboardStats } = await import("@/utils/paymentsDashboard");
    const stats = await fetchPaymentsDashboardStats({
      organizationId: "org-1",
      statusFilter: "all",
      dateFrom: new Date(2026, 10, 1),
      dateTo: new Date(2026, 10, 30),
      searchQuery: "",
    });
    expect(stats.total).toBe(2300);
    expect(stats.totalRevenue).toBe(230_000);
    expect(stats.pendingAmount).toBe(1150 * 60);
    const upTo = filters.find((f) => f.op === "lte" && f.column === "sale_date");
    const since = filters.find((f) => f.op === "gte" && f.column === "sale_date");
    // The whole of 30 Nov and from the first minute of 1 Nov, in the computer's own time.
    expect(upTo?.value).toBe(new Date(2026, 10, 30, 23, 59, 59, 999).toISOString());
    expect(since?.value).toBe(new Date(2026, 10, 1, 0, 0, 0, 0).toISOString());
  });
});

describe("reports that stopped at 1,000 rows read page by page", () => {
  const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

  it("GST Sale / Purchase Register: five reads paged, period from midnight", () => {
    const source = read("src/pages/GSTSalePurchaseRegister.tsx");
    expect(source.match(/await fetchAllRows\(\(\) => supabase/g)?.length).toBe(5);
    expect(source).toContain("localDayBounds(fromDate, toDate)");
    expect(source).not.toContain('.gte("sale_date", fromDateObj.toISOString())');
  });

  it("GSTR-3B: sale returns and purchases are paged", () => {
    const source = read("src/pages/GSTReports.tsx");
    expect(source).toMatch(/const saleReturnsData = await fetchAllPages</);
    expect(source).toMatch(/const purchaseData = await fetchAllPages</);
  });

  it("Business (Cashier) Report: no read is left unpaged", () => {
    const source = read("src/pages/DailyCashierReport.tsx");
    expect(source.match(/await fetchAllRows\(/g)?.length).toBe(10);
    const unpaged = [...source.matchAll(/const \{ data, error \} = await supabase\s+\.from\("([a-z_]+)"\)/g)].map((m) => m[1]);
    // One row per day, read by date: cannot pass 1,000.
    expect(unpaged.every((table) => table === "daily_tally_snapshot")).toBe(true);
  });

  it("E-Invoice Report: reads the bills of GST customers, not the newest 1,000 bills", () => {
    const source = read("src/pages/EInvoiceReport.tsx");
    expect(source).toContain(".not('gst_number', 'is', null)");
    expect(source).toContain("fetchInIdBatches<unknown>(");
  });

  it("Customer Ledger: the last day is taken whole and vouchers are read in batches", () => {
    const loader = read("src/utils/customerLedgerTransactions.ts");
    expect(loader).toContain('salesQuery.lte("sale_date", saleDayEndIso)');
    expect(loader).not.toContain('salesQuery.lte("sale_date", endDateStr)');
    expect(loader).toContain(".lt('sale_date', saleDayStartIso ?? priorStartDateStr)");
    expect(loader).toContain("fetchInIdBatches(allSaleIds, (batch) =>");
    const page = read("src/pages/CustomerLedgerPage.tsx");
    expect(page).toContain('salesQuery.lte("sale_date", toIso)');
  });
});
