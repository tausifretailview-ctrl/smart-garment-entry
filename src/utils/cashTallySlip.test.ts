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
  slipReceivedFromFlows,
  slipSaleAdjustments,
  slipSaleReturnRefund,
  slipSaleSummary,
  slipTotal,
  type CashTallySlipData,
} from "./cashTallySlip";

describe("cash tally slip", () => {
  it("lists the notes in use with their amounts and ₹1 coins (the Patel R Choice slip)", () => {
    const rows = slipDenominationRows({ 100: 38 }, 49);
    expect(rows.map((r) => r.label)).toEqual(["500", "200", "100", "50", "20", "10", "1"]);
    expect(rows.find((r) => r.label === "100")).toEqual({ label: "100", count: 38, amount: 3800 });
    expect(rows.at(-1)).toEqual({ label: "1", count: 49, amount: 49 });
    expect(slipCashFromNotes({ 100: 38 }, 49)).toBe(3849);
  });

  it("prints ₹2,000 notes only when some were counted, and still adds them in", () => {
    const rows = slipDenominationRows({ 2000: 2, 500: 1 }, 0);
    expect(rows[0]).toEqual({ label: "2000", count: 2, amount: 4000 });
    expect(slipCashFromNotes({ 2000: 2, 500: 1 }, 0)).toBe(4500);
    expect(slipDenominationRows({ 2000: 0, 500: 1 }, 0).some((r) => r.label === "2000")).toBe(false);
  });

  it("a coins amount with paise (an older save) prints as a coins total", () => {
    expect(slipDenominationRows({}, 12.5).at(-1)).toEqual({ label: "Coins", count: null, amount: 12.5 });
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
      bills: 2,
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

  describe("sale summary (Dec 2026: Sale − Discount − Return = Net sale, then by mode)", () => {
    const base: CashTallySlipData = {
      businessName: "Patel R Choice", receiptNo: 3, branch: "PRCAMEN", date: "2026-12-02", user: "", machine: "",
      cashier: "", narration: "", depositedAt: "2026-12-02T16:25:00Z", notes: {}, coins: 0,
      cash: 1890, card: 0, upi: 5400,
      sale: 8730, bills: 12, discount: 965, saleReturn: { amount: 1440, count: 1 }, pointsRedeemed: { amount: 0, bills: 0 },
      difference: 0,
    };

    it("Patel R Choice's day: 9695 − 965 − 1440 = 7290 = Cash 1890 + UPI 5400", () => {
      const out = slipSaleSummary({ ...base, received: { cash: 1890, card: 0, upi: 5400, bank: 0, credit: 0 } })!;
      expect(out.gross).toBe(9695);
      expect(out.net).toBe(7290);
      expect(out.received.map((l) => [l.key, l.amount])).toEqual([["cash", 1890], ["card", 0], ["upi", 5400]]);
      expect(out.receivedTotal).toBe(7290);
    });

    it("points come off the sale; credit and a return kept as credit note print so the column adds up", () => {
      const out = slipSaleSummary({
        ...base,
        sale: 5000, discount: 100, pointsRedeemed: { amount: 200, bills: 2 }, saleReturn: { amount: 500, count: 1 },
        received: { cash: 3000, card: 0, upi: 1500, bank: 0, credit: 500 },
      })!;
      expect(out.gross).toBe(5300);
      expect(out.net).toBe(4500);
      expect(out.received.map((l) => [l.key, l.amount])).toEqual([
        ["cash", 3000], ["card", 0], ["upi", 1500], ["credit", 500], ["adjusted", -500],
      ]);
      expect(out.received.at(-1)?.label).toBe("Return kept as credit note");
      expect(out.receivedTotal).toBe(4500);
    });

    it("S/R refund (money paid back) prints as its own line and comes off the net sale", () => {
      const out = slipSaleSummary({
        ...base,
        sale: 5000, discount: 0, saleReturn: { amount: 300, count: 1 }, saleReturnRefund: 200,
        received: { cash: 2500, card: 0, upi: 2000, bank: 0, credit: 0 },
      })!;
      expect(out.refund).toBe(200);
      expect(out.net).toBe(4500);
      expect(out.received.map((l) => l.key)).toEqual(["cash", "card", "upi"]);
    });

    it("S/R refund total is every mode's money back", () => {
      const modes = (cash: number, card: number, upi: number, bank = 0, credit = 0) => ({ cash, card, upi, bank, credit });
      expect(slipSaleReturnRefund({ saleReturnRefunds: modes(299, 0, 100, 50, 999) })).toBe(449);
      expect(slipSaleReturnRefund({})).toBe(0);
    });

    it("no sale figures: no summary", () => {
      expect(slipSaleSummary({ ...base, sale: null })).toBeNull();
    });

    it("received by mode: bills' money less refunds by the same mode", () => {
      const modes = (cash: number, card: number, upi: number, bank = 0, credit = 0) => ({ cash, card, upi, bank, credit });
      expect(
        slipReceivedFromFlows({
          posSales: modes(2000, 500, 3000, 0, 400),
          invoiceSales: modes(100, 0, 0),
          saleReturnRefunds: modes(299, 0, 100),
        }),
      ).toEqual(modes(1801, 500, 2900, 0, 400));
    });
  });
});
