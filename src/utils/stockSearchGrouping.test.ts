import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  fieldSalesNameGroupKey,
  joinBrands,
  readStockSearchBySizeGroup,
  sizeStockResultKey,
} from "./stockSearchGrouping";

/** KS Footwear (SQL 157): TENIS under Binny, Paragon (two size groups) and Record. */
const tenis = [
  { product_name: "TENIS", brand: "RECORD", category: "KIDS", style: null, size_group_id: "sg-1s7s" },
  { product_name: "TENIS", brand: "PARAGON", category: null, style: "TENISH", size_group_id: "sg-610" },
  { product_name: "TENIS", brand: "PARAGON", category: null, style: null, size_group_id: "sg-smoll" },
  { product_name: "TENIS ", brand: "BINNY", category: "KIDS", style: "TENISH", size_group_id: null },
  { product_name: "tenis", brand: "A WALK", category: "LD", style: null, size_group_id: "sg-610" },
];
const groups = (bySizeGroup: boolean) => new Set(tenis.map((p) => sizeStockResultKey(p, bySizeGroup))).size;

describe("stock search by article and size group", () => {
  it("is off unless the shop switched it on", () => {
    expect(readStockSearchBySizeGroup(undefined)).toBe(false);
    expect(readStockSearchBySizeGroup({})).toBe(false);
    expect(readStockSearchBySizeGroup({ stock_search_by_size_group: "true" })).toBe(false);
    expect(readStockSearchBySizeGroup({ stock_search_by_size_group: true })).toBe(true);
  });

  it("off: Size Stock keeps one result per name + brand + category + style", () => {
    expect(groups(false)).toBe(5);
    expect(sizeStockResultKey(tenis[0], false)).toBe("tenis||record||kids||");
  });

  it("on: one result per name + size group, all brands together; no size group is its own result", () => {
    expect(groups(true)).toBe(4); // 6-10 (Paragon + A Walk), 1S-7S, SMOLL, none
    expect(sizeStockResultKey(tenis[1], true)).toBe(sizeStockResultKey(tenis[4], true));
    expect(sizeStockResultKey(tenis[3], true)).toBe("TENIS||sg:");
  });

  it("Field Sales: unchanged key when off, size group added when on", () => {
    expect(fieldSalesNameGroupKey("TENIS ", "sg-610", false)).toBe("name:TENIS");
    expect(fieldSalesNameGroupKey("TENIS ", "sg-610", true)).toBe("name:TENIS|sg:sg-610");
    expect(fieldSalesNameGroupKey("tenis", null, true)).toBe("name:TENIS|sg:");
  });

  it("lists each brand once", () => {
    expect(joinBrands(["PARAGON", "A WALK", "paragon", null, " "])).toBe("PARAGON / A WALK");
  });
});

describe("screens use the setting (source)", () => {
  it("Size Stock groups with sizeStockResultKey and shows the brands", () => {
    const src = readFileSync("src/components/SizeStockDialog.tsx", "utf8");
    expect(src).toContain("const key = sizeStockResultKey(p, bySizeGroup);");
    expect(src).toContain("products!inner(id, product_name, brand, color, category, style, size_group_id)");
    expect(src).toContain("joinBrands(product.allBrands");
  });

  it("Field Sales groups by size group and its size sheet keeps to that size group", () => {
    const src = readFileSync("src/pages/salesman/SalesmanOrderEntry.tsx", "utf8");
    expect(src).toContain("fieldSalesNameGroupKey(name, v.products.size_group_id, searchBySizeGroup)");
    expect(src).toMatch(/!product\.groupBySizeGroup \|\| \(row\.size_group_id \?\? null\) === \(product\.size_group_id \?\? null\)/);
  });

  it("Settings has the switch", () => {
    const src = readFileSync("src/pages/Settings.tsx", "utf8");
    expect(src).toContain('id="stock_search_by_size_group"');
    expect(src).toContain("stock_search_by_size_group: checked === true");
  });
});
