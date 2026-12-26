import { describe, expect, it } from "vitest";
import { billSaleReturnsTotal, saleReturnItemName } from "./billSaleReturnLines";

describe("bill sale return lines", () => {
  it("adds size and colour only when the name lacks them", () => {
    expect(saleReturnItemName("TOP FORMAL", "M", "BLUE")).toBe("TOP FORMAL M BLUE");
    expect(saleReturnItemName("TOP FORMAL BLUE", "Free", "BLUE")).toBe("TOP FORMAL BLUE");
    expect(saleReturnItemName("SHIRT", "-", null)).toBe("SHIRT");
  });
  it("totals the return amounts", () => {
    expect(billSaleReturnsTotal([{ returnNumber: "a", netAmount: 1000.1, items: [] }, { returnNumber: "b", netAmount: 2044.9, items: [] }])).toBe(3045);
  });
});
