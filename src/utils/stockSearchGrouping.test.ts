import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  fieldSalesNameGroupKey,
  groupSizeKey,
  joinBrands,
  readStockSearchByArticle,
  readStockSearchBySizeGroup,
  readStockSearchSplitSizeGroups,
  sizeGroupsOfSplit,
  sizeStockResultKey,
  splitSizesBySizeGroup,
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

  it("article only: TENIS is one result, all brands and size groups; it wins over both size-group options", () => {
    expect(readStockSearchByArticle(undefined)).toBe(false);
    expect(readStockSearchByArticle({ stock_search_by_article: "true" })).toBe(false);
    const all = { stock_search_by_article: true, stock_search_by_size_group: true, stock_search_split_size_groups: true };
    expect(readStockSearchByArticle(all)).toBe(true);
    expect(readStockSearchBySizeGroup(all)).toBe(false);
    expect(readStockSearchSplitSizeGroups(all)).toBe(false);
    expect(new Set(tenis.map((p) => sizeStockResultKey(p, false, false, true))).size).toBe(1);
    expect(sizeStockResultKey(tenis[3], true, true, true)).toBe("TENIS");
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
  it("Size Stock groups with sizeStockResultKey, splits by size group and shows the brands", () => {
    const src = readFileSync("src/components/SizeStockDialog.tsx", "utf8");
    expect(src).toContain("const key = sizeStockResultKey(p, bySizeGroup, splitBySizeGroup, byArticle);");
    expect(src).toContain("resultDetails(product, bySizeGroup || byArticle)");
    expect(src).toContain("products!inner(id, product_name, brand, color, category, style, size_group_id)");
    expect(src).toContain("joinBrands(product.allBrands");
    expect(src).toContain("splitSizesBySizeGroup(p.size_group_id, sizes, shopSizeGroups)");
    // The stock sheet of a split result keeps to its own sizes.
    expect(src).toContain("return !only || only.includes(groupSizeKey(row.size));");
    expect(src).toContain("product_variants(mrp, pur_price, sale_price, barcode, size)");
  });

  it("Field Sales (Dec 2026): one result per article; the size sheet splits each size into its group", () => {
    const src = readFileSync("src/pages/salesman/SalesmanOrderEntry.tsx", "utf8");
    expect(src).toContain("fieldSalesNameGroupKey(name, null, false)");
    expect(src).toContain("split = splitSizesBySizeGroup(ownGroup.get(pid), sizesOf.get(pid) ?? [], shopSizeGroups);");
    // An order card saved before (grouped by size group) still edits its own group's sizes.
    expect(src).toContain("return (split.get(groupSizeKey(v.size)) ?? own) === wantGroup;");
    expect(src).toContain("`${item.product.product_name}|sg:${item.product.size_group_id ?? \"\"}`");
  });

  it("Settings has the three switches", () => {
    const src = readFileSync("src/pages/Settings.tsx", "utf8");
    expect(src).toContain('id="stock_search_by_article"');
    expect(src).toContain("stock_search_by_article: checked === true");
    expect(src).toContain('id="stock_search_by_size_group"');
    expect(src).toContain("stock_search_by_size_group: checked === true");
    expect(src).toContain('id="stock_search_split_size_groups"');
    expect(src).toContain("stock_search_split_size_groups: checked === true");
  });
});

/** SHOES-KS-2026: one product, size group "1-6", sizes 1-11; the shop also has "7-11". */
const shopGroups = [
  { id: "g16", group_name: "1-6", sizes: ["1", "2", "3", "4", "5", "6"] },
  { id: "g711", group_name: "7-11", sizes: ["7", "8", "9", "10", "11"] },
  { id: "g610", group_name: "6-10", sizes: ["6", "7", "8", "9", "10"] },
  { id: "g510", group_name: "5-10", sizes: [{ size: "5" }, { size: "6" }, { size: "7" }, { size: "8" }, { size: "9" }, { size: "10" }] },
];
const shoeSizes = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"];

describe("splitSizesBySizeGroup", () => {
  it("keeps the product's own sizes and gives the rest to the group that holds most of them", () => {
    const split = splitSizesBySizeGroup("g16", shoeSizes, shopGroups);
    expect(["1", "2", "3", "4", "5", "6"].map((s) => split.get(s))).toEqual(Array(6).fill("g16"));
    // 7-11 holds all five; 6-10 / 5-10 only four.
    expect(["7", "8", "9", "10", "11"].map((s) => split.get(s))).toEqual(Array(5).fill("g711"));
    expect(sizeGroupsOfSplit(split, "g16")).toEqual(["g16", "g711"]);
  });

  it("does not split a product whose sizes are all in its own group", () => {
    const split = splitSizesBySizeGroup("g16", ["1", "2", "6"], shopGroups);
    expect(sizeGroupsOfSplit(split, "g16")).toEqual(["g16"]);
  });

  it("a size in no group stays with the product's own group; no size group means no split", () => {
    const split = splitSizesBySizeGroup("g16", ["1", "2", "XL"], shopGroups);
    expect(split.get("XL")).toBe("g16");
    expect(sizeGroupsOfSplit(splitSizesBySizeGroup(null, shoeSizes, shopGroups), null)).toEqual([null]);
  });

  it("compares sizes the way the size grid does (08 = 8, spaces, capitals)", () => {
    expect(groupSizeKey("08")).toBe("8");
    expect(groupSizeKey(" xl ")).toBe("XL");
    expect(groupSizeKey({ size: "07" })).toBe("7");
    const split = splitSizesBySizeGroup("g16", ["01", " 2", "07", "11"], shopGroups);
    expect(split.get("1")).toBe("g16");
    expect(split.get("7")).toBe("g711");
  });

  it("ties go to the smaller group", () => {
    // Only 7-10 left: 7-11 (5 sizes), 6-10 (5) and 5-10 (6) all hold the four; 5-10 is bigger,
    // 6-10 and 7-11 tie on size and go by name.
    const split = splitSizesBySizeGroup("g16", ["1", "7", "8", "9", "10"], shopGroups);
    expect(split.get("7")).toBe("g610");
  });

  it("the all-brands option turns the split on too", () => {
    expect(readStockSearchSplitSizeGroups({ stock_search_split_size_groups: true })).toBe(true);
    expect(readStockSearchSplitSizeGroups({ stock_search_by_size_group: true })).toBe(true);
    expect(readStockSearchSplitSizeGroups({})).toBe(false);
    expect(readStockSearchSplitSizeGroups(null)).toBe(false);
  });

  it("Size Stock key keeps brands apart but adds the size group when only the split is on", () => {
    const p = { product_name: "SHOES", brand: "EZZY", category: null, style: null, size_group_id: "g711" };
    expect(sizeStockResultKey(p, false, true)).toBe("shoes||ezzy||||||sg:g711");
    expect(sizeStockResultKey(p, false)).toBe("shoes||ezzy||||");
  });
});
