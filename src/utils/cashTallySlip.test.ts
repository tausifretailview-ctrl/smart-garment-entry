import { describe, expect, it } from "vitest";
import {
  resolveBranchCode,
  shiftSlipAdjustments,
  slipAmountWords,
  slipCashFromNotes,
  slipDate,
  slipDateTime,
  slipDenominationRows,
  slipMoney,
  slipSaleAdjustments,
  slipTotal,
} from "./cashTallySlip";

describe("cash tally slip", () => {
  it("lists every note with its amount and coins as a total (the Patel R Choice slip)", () => {
    const rows = slipDenominationRows({ 100: 38 }, 49);
    expect(rows.map((r) => r.label)).toEqual(["2000", "500", "200", "100", "50", "20", "10", "Coins"]);
    expect(rows.find((r) => r.label === "100")).toEqual({ label: "100", count: 38, amount: 3800 });
    expect(rows.at(-1)).toEqual({ label: "Coins", count: null, amount: 49 });
    expect(slipCashFromNotes({ 100: 38 }, 49)).toBe(3849);
  });

  it("totals cash + card + UPI with the amount in words", () => {
    const total = slipTotal({ cash: 3849, card: 6840, upi: 11630 });
    expect(total).toBe(22319);
    expect(slipMoney(total)).toBe("22319.00");
    expect(slipAmountWords(total)).toBe("Rupees Twenty Two Thousand Three Hundred Nineteen Only");
    expect(slipAmountWords(10.5)).toBe("Rupees Ten and Fifty Paise Only");
  });

  it("prints dates like the bank slip", () => {
    expect(slipDate("2026-11-29")).toBe("29-Nov-26");
    expect(slipDateTime(new Date(2026, 10, 29, 21, 55).toISOString())).toBe("29-NOV-26 21:55");
    expect(slipDate("")).toBe("");
  });

  it("branch code: the setting, else the code after the shop name's dash", () => {
    expect(resolveBranchCode({ branch_code: " prcamen " }, "PATEL R CHOICE-PRCL")).toBe("PRCAMEN");
    expect(resolveBranchCode(null, "PATEL R CHOICE-PRCL")).toBe("PRCL");
    expect(resolveBranchCode({}, "P RCHOICE - PRCM")).toBe("PRCM");
    expect(resolveBranchCode({}, "Ella Noor")).toBe("ELLA NOOR");
  });

  it("day figures: sale, discount (item + bill), points redeemed and every sale return; held bills left out", () => {
    const out = slipSaleAdjustments(
      [
        { net_amount: 1000, discount_amount: 50, flat_discount_amount: 20, points_redeemed_amount: 30 },
        { net_amount: 500, discount_amount: 0, flat_discount_amount: 10, points_redeemed_amount: 0 },
        { net_amount: 900, discount_amount: 100, payment_status: "hold" },
        { net_amount: 400, discount_amount: 40, payment_status: "pending", sale_number: "Hold/12" },
      ],
      [{ net_amount: 299 }, { net_amount: 101 }],
    );
    expect(out).toEqual({
      sale: 1500,
      discount: 80,
      pointsRedeemed: { amount: 30, bills: 1 },
      saleReturn: { amount: 400, count: 2 },
    });
  });

  it("shift figures: returns taken back on the shift's bills", () => {
    const out = shiftSlipAdjustments([
      { net_amount: 700, sale_return_adjust: 300, points_redeemed_amount: 50 },
      { net_amount: 200, is_cancelled: true, sale_return_adjust: 100 },
    ]);
    expect(out.saleReturn).toEqual({ amount: 300, count: 1 });
    expect(out.pointsRedeemed).toEqual({ amount: 50, bills: 1 });
    expect(out.sale).toBe(700);
  });
});
