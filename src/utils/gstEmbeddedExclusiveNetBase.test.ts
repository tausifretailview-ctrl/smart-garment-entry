import { describe, expect, it } from "vitest";
import { getGstEmbeddedExclusiveNetBase } from "./gstRegisterUtils";

describe("getGstEmbeddedExclusiveNetBase (Sale Invoice exclusive lines hold GST)", () => {
  it("grosses a 5% bill discount up by GST: ₹1,000 + 5% → 997.50 (taxable 950)", () => {
    const net = getGstEmbeddedExclusiveNetBase([{ qty: 1, rate: 1000, total: 1050, gstPercent: 5 }], 50);
    expect(net).toBeCloseTo(997.5, 2);
    expect(net / 1.05).toBeCloseTo(950, 2);
  });

  it("keeps a line Disc % that is already in the line (no second discount)", () => {
    // 1000 − 5% = 950 + 5% GST = 997.50 saved as the line; discount shown 50.
    const net = getGstEmbeddedExclusiveNetBase([{ qty: 1, rate: 1000, total: 997.5, gstPercent: 5 }], 50);
    expect(net).toBeCloseTo(997.5, 2);
  });

  it("no discount: the lines as they are", () => {
    expect(getGstEmbeddedExclusiveNetBase([{ qty: 2, rate: 500, total: 1050, gstPercent: 5 }], 0)).toBeCloseTo(1050, 2);
  });
});
