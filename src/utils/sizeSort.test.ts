import { describe, expect, it } from "vitest";
import { addSizesToGroupOrder, orderSizeGroupSizes, sizeMatrixKey, sortSizes } from "./sizeSort";

describe("sortSizes", () => {
  it("orders letter sizes with 2XL after XXL (not at end)", () => {
    expect(sortSizes(["5XL", "L", "2XL", "XL", "XXL", "3XL"])).toEqual([
      "L",
      "XL",
      "XXL",
      "2XL",
      "3XL",
      "5XL",
    ]);
  });

  it("normalizes XXXL to 3XL position", () => {
    expect(sortSizes(["XXXL", "XL", "L"])).toEqual(["L", "XL", "XXXL"]);
  });
});

describe("sizeMatrixKey", () => {
  it("treats 06 and 6 as the same column", () => {
    expect(sizeMatrixKey("06")).toBe(sizeMatrixKey("6"));
  });
});

describe("orderSizeGroupSizes", () => {
  it("puts sizes from an import file in serial order", () => {
    expect(orderSizeGroupSizes("4X8", ["8", "7", "4", "6", "9", "5"])).toEqual(["4", "5", "6", "7", "8", "9"]);
    expect(orderSizeGroupSizes("ALPHA", ["L", "S", "XL", "M"])).toEqual(["S", "M", "L", "XL"]);
  });
  it("wraps a kids group named 11X1", () => {
    expect(orderSizeGroupSizes("11X1", ["1", "12", "11", "13"])).toEqual(["11", "12", "13", "1"]);
  });
});

describe("addSizesToGroupOrder", () => {
  it("keeps a serial group serial", () => {
    expect(addSizesToGroupOrder("6X10", ["6", "8", "10"], ["9", "7"])).toEqual(["6", "7", "8", "9", "10"]);
  });
  it("keeps a hand-made order and slots new sizes in", () => {
    expect(addSizesToGroupOrder("MIX", ["M", "S", "L"], ["XL"])).toEqual(["M", "S", "L", "XL"]);
  });
});
