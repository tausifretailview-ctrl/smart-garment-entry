import { describe, expect, it } from "vitest";
import { containsPattern, toMergeProductInfo } from "./mergeIntoProduct";

describe("mergeIntoProduct helpers", () => {
  it("maps a searched product to the merge dialog's shape, leaving deleted sizes out", () => {
    const info = toMergeProductInfo({
      id: "p1", product_name: "FLEXI C2", brand: "FLEXI", category: null, style: null, color: null,
      product_variants: [
        { id: "v1", size: "M", color: "RED", barcode: "100", stock_qty: "4" },
        { id: "v2", size: "L", color: null, barcode: null, stock_qty: 6 },
        { id: "v3", size: "XL", color: null, barcode: "300", stock_qty: 9, deleted_at: "2026-11-01" },
      ],
    });
    expect(info).toMatchObject({ product_id: "p1", product_name: "FLEXI C2", brand: "FLEXI", category: "", total_stock: 10 });
    expect(info.variants.map((v) => v.variant_id)).toEqual(["v1", "v2"]);
    expect(info.variants[1]).toEqual({ variant_id: "v2", size: "L", color: "", barcode: "", stock_qty: 6 });
  });

  it("typed wildcards stay literal in the name search", () => {
    expect(containsPattern(" flexi ")).toBe("%flexi%");
    expect(containsPattern("C_2%")).toBe("%C\\_2\\%%");
    expect(containsPattern("a*b")).toBe("%ab%");
  });
});
