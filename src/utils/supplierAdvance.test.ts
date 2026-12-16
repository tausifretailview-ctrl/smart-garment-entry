import { describe, expect, it } from "vitest";
import {
  advancePlanTotalsByBill,
  computeSupplierAdvanceEntries,
  isLegacyBillDuplicateNote,
  planAdvanceAllocation,
} from "./supplierAdvance";

const v = (id: string, date: string, amt: number, extra: Record<string, unknown> = {}) => ({
  id,
  voucher_number: `PAY/${id}`,
  voucher_date: date,
  total_amount: amt,
  discount_amount: 0,
  description: "Advance Payment to ABC",
  payment_method: "cash",
  ...extra,
});

describe("computeSupplierAdvanceEntries", () => {
  it("lists supplier-level payments as advance", () => {
    const s = computeSupplierAdvanceEntries("s1", 0, [v("a", "2026-12-01", 50000)]);
    expect(s.totalAvailable).toBe(50000);
    expect(s.entries[0]).toMatchObject({ voucherId: "a", available: 50000, amount: 50000 });
  });

  it("lets a positive opening balance take the oldest payments first", () => {
    const s = computeSupplierAdvanceEntries("s1", 30000, [
      v("b", "2026-12-05", 40000),
      v("a", "2026-12-01", 20000),
    ]);
    // a (20k) fully settles opening; b gives 10k to opening, 30k left as advance
    expect(s.entries.map((e) => [e.voucherId, e.available])).toEqual([["b", 30000]]);
    expect(s.totalAvailable).toBe(30000);
  });

  it("skips legacy bill-duplicate notes and discounted payments", () => {
    const s = computeSupplierAdvanceEntries("s1", 0, [
      v("a", "2026-12-01", 1000, { description: "Payment at purchase" }),
      v("b", "2026-12-01", 1000, { description: "Payment for Bills: 12, 13" }),
      v("c", "2026-12-01", 900, { discount_amount: 100 }),
      v("d", "2026-12-02", 500),
    ]);
    expect(s.entries.map((e) => e.voucherId)).toEqual(["d"]);
  });

  it("treats a negative opening balance as nothing to settle", () => {
    const s = computeSupplierAdvanceEntries("s1", -5000, [v("a", "2026-12-01", 1000)]);
    expect(s.totalAvailable).toBe(1000);
  });
});

describe("isLegacyBillDuplicateNote", () => {
  it("does not flag our own adjustment note", () => {
    expect(isLegacyBillDuplicateNote("Advance PAY/1 adjusted to Bill: 55")).toBe(false);
    expect(isLegacyBillDuplicateNote("Opening Balance Payment to X")).toBe(false);
  });
});

describe("planAdvanceAllocation", () => {
  const bills = [
    { billId: "b1", billRef: "1", pending: 20000 },
    { billId: "b2", billRef: "2", pending: 15000 },
    { billId: "b3", billRef: "3", pending: 25000 },
  ];

  it("spreads one 50k advance over three bills, oldest first", () => {
    const plan = planAdvanceAllocation([{ voucherId: "a", available: 50000 }], bills);
    expect(plan).toEqual([
      { voucherId: "a", billId: "b1", amount: 20000 },
      { voucherId: "a", billId: "b2", amount: 15000 },
      { voucherId: "a", billId: "b3", amount: 15000 },
    ]);
    expect(advancePlanTotalsByBill(plan).get("b3")).toBe(15000);
  });

  it("uses several advances in order and stops when bills are covered", () => {
    const plan = planAdvanceAllocation(
      [
        { voucherId: "a", available: 10000 },
        { voucherId: "b", available: 100000 },
      ],
      bills.slice(0, 2),
    );
    expect(plan).toEqual([
      { voucherId: "a", billId: "b1", amount: 10000 },
      { voucherId: "b", billId: "b1", amount: 10000 },
      { voucherId: "b", billId: "b2", amount: 15000 },
    ]);
  });

  it("respects a limit", () => {
    const plan = planAdvanceAllocation([{ voucherId: "a", available: 50000 }], bills, 25000);
    expect(plan.reduce((s, p) => s + p.amount, 0)).toBe(25000);
  });
});
