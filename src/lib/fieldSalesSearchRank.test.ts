import { describe, expect, it } from "vitest";
import { fieldSalesSearchRank, sortFieldSalesSearchResults } from "./fieldSalesSearchRank";

const entry = (name: string, barcodes: string[] = [], style?: string) => ({
  product: { product_name: name, style },
  variants: barcodes.map((barcode) => ({ barcode })),
});

describe("Field Sales search order", () => {
  it("search 5102: the article 5102 first, items whose barcode only contains 5102 after it", () => {
    // As on the shop's phone: 1945 and 2011 came back first (their barcodes hold 5102).
    const results = [
      entry("1945", ["8905102001945"]),
      entry("2011", ["8905102002011"]),
      entry("5102", ["8901234567890"]),
      entry("7051025", ["8909999000001"]),
    ];
    expect(sortFieldSalesSearchResults(results, "5102").map((r) => r.product.product_name)).toEqual([
      "5102",
      "7051025",
      "1945",
      "2011",
    ]);
  });

  it("exact, name starts with, barcode starts with, a word of the name, name contains, then the rest", () => {
    expect(fieldSalesSearchRank(entry("5102"), "5102")).toBe(0);
    expect(fieldSalesSearchRank(entry("X", ["5102"]), "5102")).toBe(0);
    expect(fieldSalesSearchRank(entry("X", [], "5102"), "5102")).toBe(0);
    expect(fieldSalesSearchRank(entry("5102 BLACK"), "5102")).toBe(1);
    expect(fieldSalesSearchRank(entry("X", ["51020001"]), "5102")).toBe(2);
    expect(fieldSalesSearchRank(entry("RED CHIEF 5102"), "5102")).toBe(3);
    expect(fieldSalesSearchRank(entry("7051025"), "5102")).toBe(4);
    expect(fieldSalesSearchRank(entry("X", ["8905102"]), "5102")).toBe(5);
  });

  it("is case-insensitive and keeps the incoming order (most stock first) within a rank", () => {
    const results = [entry("Sparx A"), entry("sparx b"), entry("ADIDAS", [], "SPARX-LIKE")];
    expect(sortFieldSalesSearchResults(results, "SPARX").map((r) => r.product.product_name)).toEqual([
      "Sparx A",
      "sparx b",
      "ADIDAS",
    ]);
  });
});
