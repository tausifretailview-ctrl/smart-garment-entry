import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildOutstandingAging,
  fetchOutstandingAgingFromDb,
  outstandingAgingFromRpcRows,
  resetOutstandingAgingProbe,
} from "./outstandingAging";

const today = new Date("2026-12-24T12:00:00+05:30");

describe("buildOutstandingAging (browser fallback)", () => {
  const customers = [
    { id: "c1", customer_name: "Asha", phone: "9", opening_balance: 500 },
    { id: "c2", customer_name: "Bina", phone: null, opening_balance: 0 },
  ];

  it("uses the larger of bill paid and receipts, skips advance/CN receipts, ages by bill date", () => {
    const sales = [
      { id: "s1", customer_id: "c2", net_amount: 1000, paid_amount: 200, sale_return_adjust: 0, sale_date: "2026-12-20T10:00:00+05:30" },
      { id: "s2", customer_id: "c2", net_amount: 800, paid_amount: 0, sale_return_adjust: 100, sale_date: "2026-10-01T10:00:00+05:30" },
    ];
    const vouchers = [
      { reference_id: "s1", reference_type: "sale", total_amount: 300 },
      { reference_id: "s1", reference_type: "sale", total_amount: 999, payment_method: "advance_adjustment" },
      { reference_id: "s2", reference_type: null, total_amount: 50, description: "CN adjusted" },
    ];
    const map = buildOutstandingAging(customers, sales, vouchers, today);
    const b = map.get("c2")!;
    expect(b.totalOutstanding).toBe(700 + 700);
    expect(b.invoiceCount).toBe(2);
    expect(b.aging.current).toBe(700);
    expect(b.aging.d90).toBe(700);
  });

  it("puts the unpaid opening balance in 90+ (oldest 999 days when there are no bills)", () => {
    const map = buildOutstandingAging(customers, [], [{ reference_id: "c1", reference_type: "customer", total_amount: 200 }], today);
    const a = map.get("c1")!;
    expect(a.totalOutstanding).toBe(300);
    expect(a.aging.d90plus).toBe(300);
    expect(a.dueAging.d90plus).toBe(300);
    expect(a.oldestDays).toBe(999);
    expect(a.maxOverdueDays).toBe(365);
  });
});

describe("outstandingAgingFromRpcRows", () => {
  it("turns database rows (numbers as text) into the tab's shape", () => {
    const map = outstandingAgingFromRpcRows([
      {
        customer_id: "c1", customer_name: "Asha", phone: "9", total_outstanding: "1200.00", invoice_count: 2, oldest_days: 40,
        age_current: "0", age_d30: "200", age_d60: "1000", age_d90: "0", age_d90plus: null,
        due_current: "200", due_d30: "1000", due_d60: "0", due_d90: "0", due_d90plus: "0", max_overdue_days: 25,
      },
    ]);
    expect(map.get("c1")).toEqual({
      id: "c1", name: "Asha", phone: "9", totalOutstanding: 1200, invoiceCount: 2, oldestDays: 40,
      aging: { current: 0, d30: 200, d60: 1000, d90: 0, d90plus: 0 },
      dueAging: { current: 200, d30: 1000, d60: 0, d90: 0, d90plus: 0 },
      maxOverdueDays: 25,
    });
  });
});

describe("fetchOutstandingAgingFromDb", () => {
  beforeEach(() => resetOutstandingAgingProbe());

  it("returns null and stops asking once the function is missing", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    const client = { rpc } as never;
    expect(await fetchOutstandingAgingFromDb(client, "org")).toBeNull();
    expect(await fetchOutstandingAgingFromDb(client, "org")).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("throws other errors", async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "42501", message: "Not authorized" } }) } as never;
    await expect(fetchOutstandingAgingFromDb(client, "org")).rejects.toBeTruthy();
  });
});
