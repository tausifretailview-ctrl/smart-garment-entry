import { describe, expect, it } from "vitest";
import { groupDeadStockBySize, inPurchaseRange } from "./sizeWiseDeadStock";

describe("groupDeadStockBySize", () => {
  it("adds up items, stock and value per size in size order", () => {
    const rows = [
      { size: "XL", current_stock: 2, stock_value: 200 },
      { size: "M", current_stock: 3, stock_value: 300 },
      { size: "XL", current_stock: 1, stock_value: 100 },
      { size: null, current_stock: 4, stock_value: 40 },
      { size: "S", current_stock: 5, stock_value: 50 },
    ];
    expect(groupDeadStockBySize(rows)).toEqual([
      { size: "S", items: 1, stock: 5, value: 50 },
      { size: "M", items: 1, stock: 3, value: 300 },
      { size: "XL", items: 2, stock: 3, value: 300 },
      { size: "No size", items: 1, stock: 4, value: 40 },
    ]);
  });
});

describe("inPurchaseRange", () => {
  const from = new Date(2026, 0, 1);
  const to = new Date(2026, 5, 30);
  it("keeps all rows when no dates are picked", () => {
    expect(inPurchaseRange(null, null, null)).toBe(true);
  });
  it("checks both ends", () => {
    expect(inPurchaseRange("2026-03-10", from, to)).toBe(true);
    expect(inPurchaseRange("2025-12-31", from, to)).toBe(false);
    expect(inPurchaseRange("2026-07-01", from, to)).toBe(false);
    expect(inPurchaseRange(null, from, null)).toBe(false);
  });
});
