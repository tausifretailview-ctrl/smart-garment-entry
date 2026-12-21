import { describe, expect, it } from "vitest";
import { saleLineMrpMargin } from "./saleLineMrpMargin";

describe("Sale Bill MRP margin (MRP less sale price)", () => {
  it("MRP × qty less the line total, % of MRP", () => {
    expect(saleLineMrpMargin({ mrp: 1500, units: 2, lineTotal: 2400 })).toEqual({ amount: 600, percent: 20 });
  });
  it("negative when sold above MRP", () => {
    expect(saleLineMrpMargin({ mrp: 100, units: 1, lineTotal: 110 })).toEqual({ amount: -10, percent: -10 });
  });
  it("no MRP or no quantity: nothing to show", () => {
    expect(saleLineMrpMargin({ mrp: 0, units: 3, lineTotal: 300 })).toBeNull();
    expect(saleLineMrpMargin({ mrp: 500, units: 0, lineTotal: 0 })).toBeNull();
  });
});
