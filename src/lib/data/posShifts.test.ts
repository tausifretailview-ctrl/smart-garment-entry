import { describe, expect, it } from "vitest";
import {
  cashierDiscount,
  cleanCounterNames,
  denominationTotal,
  discountLimitProblem,
  expectedShiftCash,
  groupShiftTotals,
  isMissingShiftTable,
  openShiftErrorMessage,
  readPosDiscountLimit,
  readPosShiftSettings,
  summarizeShiftSales,
  toPosShiftSettingsRow,
  toShift,
  type ShiftSaleRow,
} from "./posShifts";

const sale = (over: Partial<ShiftSaleRow>): ShiftSaleRow => ({
  id: Math.random().toString(36).slice(2),
  sale_number: "POS/1",
  sale_type: "pos",
  customer_id: null,
  payment_method: "cash",
  payment_status: "completed",
  net_amount: 0,
  paid_amount: 0,
  sale_return_adjust: 0,
  cash_amount: 0,
  card_amount: 0,
  upi_amount: 0,
  refund_amount: 0,
  is_cancelled: false,
  pos_shift_id: "s1",
  ...over,
});

describe("Counter shifts: settings", () => {
  it("off until switched on; counters cleaned; a shift required by default", () => {
    expect(readPosShiftSettings(null)).toEqual({ enabled: false, counters: ["Counter 1"], requireShift: true });
    expect(
      readPosShiftSettings({ pos_shifts: { enabled: true, counters: [" Counter 1 ", "counter 1", "", "Billing  2"], require_shift: false } }),
    ).toEqual({ enabled: true, counters: ["Counter 1", "Billing 2"], requireShift: false });
    expect(toPosShiftSettingsRow({ enabled: true, counters: ["A", "a", "B"], requireShift: true })).toEqual({
      enabled: true,
      counters: ["A", "B"],
      require_shift: true,
    });
    expect(cleanCounterNames(["x".repeat(60)])[0]).toHaveLength(40);
  });

  it("note count: notes by value plus coins in rupees", () => {
    expect(denominationTotal({ 500: 4, 200: 3, 100: 2, 50: 1, 20: 5, 10: 2, coins: 37.5 })).toBe(2000 + 600 + 200 + 50 + 100 + 20 + 37.5);
    expect(denominationTotal({ 500: -2, 100: 1.7 })).toBe(100);
    expect(denominationTotal({})).toBe(0);
  });
});

describe("Counter shifts: figures", () => {
  it("cash, UPI, card, credit and bills by the Cash Tally rules; held and cancelled bills left out", () => {
    const s = summarizeShiftSales([
      sale({ payment_method: "cash", net_amount: 500, paid_amount: 500, cash_amount: 500 }),
      sale({ payment_method: "upi", net_amount: 300, paid_amount: 300, upi_amount: 300 }),
      sale({ payment_method: "card", net_amount: 200, paid_amount: 200, card_amount: 200 }),
      sale({ payment_method: "multiple", net_amount: 1000, paid_amount: 1000, cash_amount: 400, upi_amount: 600 }),
      sale({ payment_method: "pay_later", payment_status: "pending", net_amount: 700, customer_id: "c" }),
      sale({ payment_method: "cash", net_amount: 999, cash_amount: 999, is_cancelled: true }),
      sale({ sale_number: "Hold/3", payment_method: "pay_later", payment_status: "hold", net_amount: 450 }),
    ]);
    expect(s).toEqual({ bills: 5, sales: 2700, cash: 900, upi: 900, card: 200, credit: 700, cashIn: 900 });
    expect(expectedShiftCash(2000, s)).toBe(2900);
  });

  it("an empty shift expects just the opening cash", () => {
    const s = summarizeShiftSales([]);
    expect(s).toEqual({ bills: 0, sales: 0, cash: 0, upi: 0, card: 0, credit: 0, cashIn: 0 });
    expect(expectedShiftCash(1500, s)).toBe(1500);
  });

  it("totals per cashier and per counter; short / excess only from closed shifts", () => {
    const shift = (id: string, counter: string, cashier: string, status: "open" | "closed", difference: number | null) =>
      toShift({ id, organization_id: "o", counter_name: counter, user_id: "u", cashier_name: cashier, status, opened_at: "2026-11-29T03:30:00Z", opening_cash: 0, difference });
    const sum = (sales: number, cash: number) => ({ bills: 1, sales, cash, upi: 0, card: 0, credit: 0, cashIn: cash });
    const rows = [
      { shift: shift("1", "Counter 1", "RAJU", "closed", -20), summary: sum(1000, 600) },
      { shift: shift("2", "Counter 2", "RAJU", "closed", 5), summary: sum(500, 500) },
      { shift: shift("3", "Counter 1", "AMIT", "open", null), summary: sum(2000, 100) },
    ];
    expect(groupShiftTotals(rows, "cashier").map((g) => [g.key, g.shifts, g.sales, g.cash, g.difference])).toEqual([
      ["AMIT", 1, 2000, 100, 0],
      ["RAJU", 2, 1500, 1100, -15],
    ]);
    expect(groupShiftTotals(rows, "counter").map((g) => [g.key, g.shifts, g.sales, g.difference])).toEqual([
      ["Counter 1", 2, 3000, -20],
      ["Counter 2", 1, 500, 5],
    ]);
  });
});

describe("Counter shifts: messages", () => {
  it("names the reason a shift did not open", () => {
    expect(openShiftErrorMessage({ code: "23505", message: 'duplicate key value violates unique constraint "pos_shifts_one_open_per_counter"' }, "Counter 1")).toBe(
      "Counter 1 already has an open shift. Close it there, or pick another counter.",
    );
    expect(openShiftErrorMessage({ code: "23505", message: 'violates unique constraint "pos_shifts_one_open_per_cashier"' }, "Counter 1")).toBe(
      "You already have a shift open. Close it first.",
    );
    expect(openShiftErrorMessage({ code: "42P01", message: 'relation "public.pos_shifts" does not exist' }, "C")).toBe(
      "Run SQL 82 (Counter shifts) in the database first.",
    );
    expect(isMissingShiftTable({ code: "PGRST205", message: "Could not find the table 'public.pos_shifts'" })).toBe(true);
    expect(isMissingShiftTable({ code: "23505", message: "dup" })).toBe(false);
  });
});

describe("Discount limit per cashier", () => {
  const lines = [
    { mrp: 100, quantity: 2, discountPercent: 10, discountAmount: 0 }, // ₹20 off ₹200
    { mrp: 50, quantity: 4, discountPercent: 0, discountAmount: 10 }, // ₹10 off ₹200
  ];

  it("line % and ₹ discounts plus the flat discount, against MRP", () => {
    expect(cashierDiscount(lines, 10)).toEqual({ amount: 40, percent: 10, worstLinePercent: 10 });
    expect(cashierDiscount([], 0)).toEqual({ amount: 0, percent: 0, worstLinePercent: 0 });
  });

  it("no limit = anything; over the limit on the bill or on one item is refused", () => {
    expect(discountLimitProblem(lines, 10, null)).toBeNull();
    expect(discountLimitProblem(lines, 10, 10)).toBeNull();
    expect(discountLimitProblem(lines, 10, 5)).toBe("Discount on this bill is 10% (your limit is 5%). Ask a manager to bill it.");
    expect(discountLimitProblem([{ mrp: 100, quantity: 1, discountPercent: 20 }, { mrp: 900, quantity: 1 }], 0, 5)).toBe(
      "One item has 20% off (your limit is 5%). Ask a manager to bill it.",
    );
  });

  it("reads the limit from the user's rights; blank or nonsense = no limit", () => {
    expect(readPosDiscountLimit({ limits: { pos_discount_percent: 5 } })).toBe(5);
    expect(readPosDiscountLimit({ limits: { pos_discount_percent: 0 } })).toBe(0);
    expect(readPosDiscountLimit({ limits: { pos_discount_percent: null } })).toBeNull();
    expect(readPosDiscountLimit({ limits: { pos_discount_percent: "abc" } })).toBeNull();
    expect(readPosDiscountLimit(null)).toBeNull();
  });
});
