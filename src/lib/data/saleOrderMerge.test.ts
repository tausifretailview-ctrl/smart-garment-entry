import { describe, expect, it } from "vitest";
import { convertedFromNote, mergeOrdersProblem, overStockLine, shareStockAcrossLines } from "./saleOrderConversion";

const o = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  order_number: `SO/${id}`,
  customer_id: "c1",
  customer_name: "BALAJI FOOTWEAR",
  status: "pending",
  tax_type: "inclusive",
  ...extra,
});

describe("Merge pending sale orders into one bill", () => {
  it("allows two or more open orders of one customer", () => {
    expect(mergeOrdersProblem([o("1"), o("2", { status: "partial" })])).toBeNull();
  });
  it("needs at least two orders", () => {
    expect(mergeOrdersProblem([o("1")])).toMatch(/two or more/);
  });
  it("refuses different customers, closed orders and mixed GST", () => {
    expect(mergeOrdersProblem([o("1"), o("2", { customer_id: "c2" })])).toMatch(/different customers/);
    expect(mergeOrdersProblem([o("1"), o("2", { status: "confirmed" })])).toMatch(/SO\/2 is not pending/);
    expect(mergeOrdersProblem([o("1"), o("2", { tax_type: "exclusive" })])).toMatch(/inclusive/);
  });
  it("notes every order on the bill", () => {
    expect(convertedFromNote(["SO/26-27/23", "SO/26-27/26"])).toBe("Converted from Sale Orders SO/26-27/23, SO/26-27/26");
    expect(convertedFromNote(["SO/1"])).toBe("Converted from Sale Order SO/1");
  });
  it("shares one item's stock between orders, older order first", () => {
    const out = shareStockAcrossLines([
      { stockKey: "p1|red|8", pending_qty: 4, stock_qty: 5 },
      { stockKey: "p1|red|8", pending_qty: 3, stock_qty: 5 },
      { stockKey: "p2||9", pending_qty: 2, stock_qty: 0 },
    ]);
    expect(out.map((l) => l.convert_qty)).toEqual([4, 1, 0]);
    expect(out.map((l) => l.selected)).toEqual([true, true, false]);
  });
  it("finds an item ticked beyond its stock across orders", () => {
    const lines = [
      { stockKey: "k", stock_qty: 5, convert_qty: 4, product_name: "A", size: "8" },
      { stockKey: "k", stock_qty: 5, convert_qty: 2, product_name: "A", size: "8" },
    ];
    expect(overStockLine(lines)?.product_name).toBe("A");
    expect(overStockLine([lines[0]])).toBeNull();
  });
});
