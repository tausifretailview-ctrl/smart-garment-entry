import { describe, expect, it } from "vitest";
import { purchaseOrderLineTotal, purchaseOrderTotals } from "./purchaseOrderTotals";

describe("purchaseOrderTotals", () => {
  it("adds GST on exclusive rates and rounds net to the rupee", () => {
    const t = purchaseOrderTotals(
      [
        { qty: 10, rate: 255, gstPercent: 5 },
        { qty: 3, rate: 99.5, gstPercent: 12 },
      ],
      "exclusive",
    );
    expect(t.totalQty).toBe(13);
    expect(t.grossAmount).toBe(2848.5);
    expect(t.gstAmount).toBe(163.32);
    expect(t.netAmount).toBe(3012);
    expect(t.roundOff).toBe(0.18);
  });

  it("line Disc % and bill discount come off before GST", () => {
    const t = purchaseOrderTotals([{ qty: 10, rate: 100, discountPercent: 10, gstPercent: 5 }], "exclusive", 100, 50);
    expect(t.itemDiscount).toBe(100);
    expect(t.discountAmount).toBe(200);
    expect(t.taxableAmount).toBe(800);
    expect(t.gstAmount).toBe(40);
    expect(t.netAmount).toBe(890);
  });

  it("inclusive rates: GST is taken out of the amount, net is not raised", () => {
    const t = purchaseOrderTotals([{ qty: 1, rate: 105, gstPercent: 5 }], "inclusive");
    expect(t.taxableAmount).toBe(100);
    expect(t.gstAmount).toBe(5);
    expect(t.netAmount).toBe(105);
    expect(purchaseOrderLineTotal({ qty: 1, rate: 105, gstPercent: 5 }, "inclusive")).toBe(105);
  });
});
