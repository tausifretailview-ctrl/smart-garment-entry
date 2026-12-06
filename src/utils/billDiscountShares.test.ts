import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { billDiscountRatio, splitOverLines } from "./billDiscountShares";
import { allocateMixPaymentToBill } from "./mixPaymentAllocation";
import { computePosBillGst } from "./posGstTotals";

/**
 * Code review 6 Dec 2026, items B1 to B3 (Sales Invoice payment and GST).
 */

describe("the bill discount split over the lines (B2, B3)", () => {
  it("parts always add up to the bill discount, to the paisa", () => {
    const parts = splitOverLines(100, [333.33, 333.33, 333.34]);
    expect(parts.reduce((s, p) => s + p, 0)).toBeCloseTo(100, 10);
    const odd = splitOverLines(10, [1, 1, 1]);
    expect(odd.reduce((s, p) => s + p, 0)).toBeCloseTo(10, 10);
    expect(odd).toEqual([3.34, 3.33, 3.33]);
  });

  it("a round off down splits the same way, and nothing to split gives zeros", () => {
    const parts = splitOverLines(-0.5, [900, 100]);
    expect(parts).toEqual([-0.45, -0.05]);
    expect(splitOverLines(100, [0, 0])).toEqual([0, 0]);
    expect(splitOverLines(0, [500, 500])).toEqual([0, 0]);
  });

  it("rate 2,000, 50% line discount, bill discount 100, GST 5% exclusive: 945 (was 947.50)", () => {
    const lineAfterLineDiscount = 2000 - 1000;
    const [part] = splitOverLines(100, [lineAfterLineDiscount]);
    expect(part).toBe(100);
    const taxable = lineAfterLineDiscount - part;
    const gst = Math.round(taxable * 5) / 100;
    expect(taxable).toBe(900);
    expect(gst).toBe(45);
    expect(taxable + gst).toBe(945);

    // The old split took 1,000 / 2,000 of the bill discount: GST on 950.
    const oldPart = (lineAfterLineDiscount / 2000) * 100;
    expect(oldPart).toBe(50);
    expect(900 + Math.round((lineAfterLineDiscount - oldPart) * 5) / 100).toBe(947.5);
  });

  it("Sales Invoice now splits like POS (computePosBillGst)", () => {
    const lines = [
      { netAmount: 1000, gstPer: 5 },
      { netAmount: 600, gstPer: 12 },
    ];
    const pos = computePosBillGst(lines, "exclusive", 160);
    const parts = splitOverLines(160, lines.map((l) => l.netAmount));
    const invoiceGst = lines.reduce(
      (s, l, i) => s + Math.round(((l.netAmount - parts[i]) * l.gstPer) / 100 * 100) / 100,
      0,
    );
    expect(invoiceGst).toBeCloseTo(pos.totalGst, 2);
  });

  it("the garment slab sees the real price after the bill discount", () => {
    // 2 pieces: 3,000 with 40% line discount (1,800) and 1,000; bill discount 280.
    const ratio = billDiscountRatio(280, [1800, 1000]);
    expect(ratio).toBeCloseTo(0.1, 10);
    // Piece 1 really sells at 1,800 - 180 = 1,620. The old ratio (280 / 4,000 = 7%) said 1,674.
    expect(1800 * (1 - ratio)).toBeCloseTo(1620, 6);
    expect(billDiscountRatio(500, [100])).toBe(1);
    expect(billDiscountRatio(50, [])).toBe(0);
  });

  it("a return gets the price the piece was sold at", () => {
    // Rate 1,000 with 10% line discount (900) and a 1,000 line; bill discount 95 (5% of 1,900).
    const parts = splitOverLines(95, [900, 1000]);
    expect(parts).toEqual([45, 50]);
    expect(900 - parts[0]).toBe(855);
    // Old: 900 / 2,000 × 95 = 42.75, so a return credited 857.25 for a piece sold at 855.
    expect(900 - (900 / 2000) * 95).toBe(857.25);
  });
});

describe("Sales Invoice and POS use the split", () => {
  const invoice = readFileSync(join(process.cwd(), "src/pages/SalesInvoice.tsx"), "utf8");
  const pos = readFileSync(join(process.cwd(), "src/hooks/useSaveSale.tsx"), "utf8");

  it("Sales Invoice GST and slab ratio split over values after line discount", () => {
    expect(invoice).toContain("const billDiscountRatio = billDiscountRatioFor(flatDiscountAmount, lineValuesForBillDiscount);");
    expect(invoice).toContain("const flatDiscountParts = splitOverLines(flatDiscountAmount, lineValuesForBillDiscount);");
    expect(invoice).not.toContain("(baseAmount / grossAmount) * flatDiscountAmount");
    expect(invoice).not.toContain("flatDiscountAmount / grossAmount");
  });

  it("new and edited invoices save line parts that add up to the bill's", () => {
    expect(invoice.match(/const savedFlatParts = splitOverLines\(flatDiscountAmount \|\| 0, savedLineValues\);/g)?.length).toBe(2);
    expect(invoice.match(/const savedRoundOffParts = splitOverLines\(roundOff \|\| 0, savedLineValues\);/g)?.length).toBe(2);
    expect(invoice).not.toContain("(itemGross / persistedGrossAmount)");
  });

  it("POS saves line parts that add up to the bill's", () => {
    expect(pos).toContain("const flatParts = splitOverLines(saleData.flatDiscountAmount || 0, lineValues);");
    expect(pos).not.toContain("(itemGross / subTotal) * flatDiscount");
  });
});

describe("Sales Invoice mix payment keeps the bank and finance parts (B1)", () => {
  const invoice = readFileSync(join(process.cwd(), "src/pages/SalesInvoice.tsx"), "utf8");

  it("bank transfer and finance go in the card column, so paid = cash + card + UPI", () => {
    const applied = allocateMixPaymentToBill({
      billAmount: 50000,
      cashAmount: 5000,
      cardAmount: 0,
      upiAmount: 5000,
      bankAmount: 10000,
      financeAmount: 30000,
    });
    expect(applied.card).toBe(40000);
    expect(applied.cash + applied.card + applied.upi).toBe(50000);
    expect(applied.totalApplied).toBe(50000);
  });

  it("the new-bill save stores the applied amounts, not cash / UPI / card alone", () => {
    expect(invoice).toContain("bankAmount: paymentOverride.bankAmount,");
    expect(invoice).toContain("financeAmount: paymentOverride.financeAmount,");
    expect(invoice).toContain("paid_amount: appliedTender?.totalApplied ?? 0,");
    expect(invoice).toContain("card_amount: appliedTender?.card ?? 0,");
    expect(invoice).not.toContain("card_amount: paymentOverride?.cardAmount ?? 0,");
    expect(invoice).toContain("await salesFinanceFields(");
  });
});
