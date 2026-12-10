import { describe, expect, it } from "vitest";
import { computePurchaseBillTotals } from "./excelImportUtils";

// 10 pcs @ 100, 10% line disc, 5% GST, bill discount 50.
const lines = [{ qty: 10, pur_price: 100, discount_percent: 10, line_total: 900, gst_per: 5 }];

describe("purchase discount before / after GST setting", () => {
  it("default: discount before GST (GST on discounted amount)", () => {
    const t = computePurchaseBillTotals(lines, 50, 0, false);
    expect(t.taxableAmount).toBe(850);
    expect(t.gstTaxableAmount).toBe(850);
    expect(t.gstAmount).toBe(42.5);
    expect(t.netAmount).toBe(Math.round(892.5));
  });

  it("discount after GST: GST on full amount, discounts come off after", () => {
    const t = computePurchaseBillTotals(lines, 50, 0, false, true);
    expect(t.gstTaxableAmount).toBe(1000);
    expect(t.gstAmount).toBe(50);
    expect(t.netAmount).toBe(900); // 1000 + 50 GST - 100 line disc - 50 bill disc
  });

  it("DC purchase stays GST free either way", () => {
    const t = computePurchaseBillTotals(lines, 50, 0, true, true);
    expect(t.gstAmount).toBe(0);
    expect(t.netAmount).toBe(850);
  });
});
