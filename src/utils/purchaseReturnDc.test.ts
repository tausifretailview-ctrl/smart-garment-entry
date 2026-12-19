import { describe, expect, it } from "vitest";
import { computePurchaseBillGst } from "./excelImportUtils";
import {
  calculatePurchaseReturnTotals,
  derivePurchaseReturnLineDiscount,
  inferPurchaseReturnTaxType,
} from "./purchaseReturnDc";

describe("derivePurchaseReturnLineDiscount", () => {
  it("returns zero when line_total equals qty × rate", () => {
    expect(derivePurchaseReturnLineDiscount({ qty: 2, pur_price: 1295, line_total: 2590 })).toEqual({
      discount_amount: 0,
      discount_percent: 0,
    });
  });

  it("recovers the saved line discount from line_total", () => {
    expect(derivePurchaseReturnLineDiscount({ qty: 2, pur_price: 1000, line_total: 1800 })).toEqual({
      discount_amount: 200,
      discount_percent: 10,
    });
  });

  it("ignores paise rounding noise", () => {
    expect(derivePurchaseReturnLineDiscount({ qty: 1, pur_price: 99.99, line_total: 99.987 }).discount_amount).toBe(0);
  });
});

const line = (line_total: number, gst_per: number) => ({ line_total, gst_per });

describe("purchase return totals", () => {
  it("GST Exclusive: to the paisa, no ₹1,084.997", () => {
    const t = calculatePurchaseReturnTotals([line(1033.33, 5)], "exclusive", 0);
    expect(t).toEqual({ grossAmount: 1033.33, gstAmount: 51.67, netAmount: 1085 });
  });

  it("GST Exclusive matches the purchase bill's GST with a bill discount over mixed rates", () => {
    const lines = [line(1033.33, 5), line(2599.99, 18), line(455.5, 12)];
    const t = calculatePurchaseReturnTotals(lines, "exclusive", 123.45);
    expect(t.gstAmount).toBe(computePurchaseBillGst(lines, 123.45, false));
    expect(t.grossAmount).toBe(4088.82);
    // Net = taxable (gross − discount) + GST, to the paisa.
    expect(t.netAmount).toBe(Math.round((4088.82 - 123.45 + t.gstAmount) * 100) / 100);
  });

  it("GST Inclusive: the rate holds the GST; the net is what the lines say after the discount", () => {
    const t = calculatePurchaseReturnTotals([line(1050, 5)], "inclusive", 105);
    expect(t.netAmount).toBe(945);
    expect(t.gstAmount).toBe(45);
    expect(t.grossAmount).toBe(1000);
  });

  it("DC: no GST", () => {
    expect(calculatePurchaseReturnTotals([line(1000, 5)], "dc", 50)).toEqual({ grossAmount: 1000, gstAmount: 0, netAmount: 950 });
  });

  it("a saved return reopens with its own GST type", () => {
    // Saved Exclusive: gross = the lines.
    expect(inferPurchaseReturnTaxType({ isDc: false, grossAmount: 1033.33, gstAmount: 51.67, lineTotal: 1033.33 })).toBe("exclusive");
    // Saved Inclusive: gross = the lines without GST.
    expect(inferPurchaseReturnTaxType({ isDc: false, grossAmount: 1000, gstAmount: 50, lineTotal: 1050 })).toBe("inclusive");
    expect(inferPurchaseReturnTaxType({ isDc: false, grossAmount: 1000, gstAmount: 45, lineTotal: 1050 })).toBe("inclusive");
    expect(inferPurchaseReturnTaxType({ isDc: true, grossAmount: 1000, gstAmount: 0, lineTotal: 1000 })).toBe("dc");
  });
});

describe("purchase return round off", () => {
  it("rounds the net to the nearest rupee", async () => {
    const { purchaseReturnAutoRoundOff } = await import("./purchaseReturnDc");
    expect(purchaseReturnAutoRoundOff(88152.75)).toBe(0.25);
    expect(purchaseReturnAutoRoundOff(1084.4)).toBe(-0.4);
    expect(purchaseReturnAutoRoundOff(500)).toBe(0);
  });

  it("saves again without round_off when the column is missing", async () => {
    const { withoutRoundOffIfMissing } = await import("./purchaseReturnDc");
    const seen: Record<string, unknown>[] = [];
    const res = await withoutRoundOffIfMissing({ net_amount: 10, round_off: 0.25 }, async (p) => {
      seen.push(p);
      return "round_off" in p
        ? { error: { message: "Could not find the 'round_off' column of 'purchase_returns' in the schema cache" } }
        : { error: null };
    });
    expect(res.error).toBeNull();
    expect(seen).toEqual([{ net_amount: 10, round_off: 0.25 }, { net_amount: 10 }]);
  });
});
