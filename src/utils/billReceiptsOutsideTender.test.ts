import { describe, expect, it } from "vitest";
import { billReceiptsOutsideTender } from "./customerBalanceUtils";

describe("billReceiptsOutsideTender (editing a POS bill keeps day-close cash right)", () => {
  const saleDate = "2026-12-01T06:30:00.000Z"; // 1 Dec, India

  it("counts later-day receipts and advance, not same-day receipts or credit notes", () => {
    const out = billReceiptsOutsideTender(
      [
        { total_amount: 300, payment_method: "cash", voucher_date: "2026-12-01" }, // counter tender
        { total_amount: 450, discount_amount: 50, payment_method: "upi", voucher_date: "2026-12-05" },
        { total_amount: 200, payment_method: "advance_adjustment", voucher_date: "2026-12-01" },
        { total_amount: 100, payment_method: "credit_note_adjustment", voucher_date: "2026-12-07" },
      ],
      saleDate,
    );
    expect(out).toEqual({ laterDay: 500, advance: 200 });
  });

  it("is zero for an ordinary bill", () => {
    expect(billReceiptsOutsideTender([], saleDate)).toEqual({ laterDay: 0, advance: 0 });
  });
});
