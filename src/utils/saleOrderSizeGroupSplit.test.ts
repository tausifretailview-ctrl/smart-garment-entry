import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

import { splitSearchGroupBySizeGroup, type SaleOrderProductSearchGroup } from "./saleOrderProductSearch";

const groups = [
  { id: "g8x10", group_name: "8X10", sizes: ["8", "9", "10"] },
  { id: "g11x1", group_name: "11X1", sizes: ["11", "12", "13", "1"] },
  { id: "g2x5", group_name: "2X5", sizes: ["2", "3", "4", "5"] },
  { id: "g6x11", group_name: "6X11", sizes: ["6", "7", "8", "9", "10", "11"] },
];

const variant = (id: string, product_id: string, size: string) => ({
  id,
  product_id,
  size,
  sale_price: 300,
  mrp: 0,
  barcode: id,
  stock_qty: 1,
  product_name: "BINGO VELCRO",
  brand: "CAMPUS",
  category: "",
  color: "BLACK",
  style: "",
  gst_per: 5,
  hsn_code: "",
});

const searchGroup: SaleOrderProductSearchGroup = {
  productName: "BINGO VELCRO",
  brand: "CAMPUS",
  category: "",
  style: "",
  gst_per: 5,
  hsn_code: "",
  productIds: ["adult", "kids"],
  representative: variant("a8", "adult", "8"),
  variants: [variant("a8", "adult", "8"), variant("k8", "kids", "8")],
  totalStock: 0,
  sizeCount: 0,
  colorCount: 1,
  colors: ["BLACK"],
};

describe("Sale Order search split by size group", () => {
  it("keeps kids 8-11 and adult 8-11 in their own results", () => {
    // Adult product (own group 6X11) also holds 2-5; kids product (8X10) also holds 11-13 and 1.
    const rows = [
      ...["2", "3", "4", "5", "6", "7", "8", "9", "10", "11"].map((size) => ({ product_id: "adult", size, stock_qty: 10, sale_price: 400 })),
      ...["8", "9", "10", "11", "12", "13", "1"].map((size) => ({ product_id: "kids", size, stock_qty: 5, sale_price: 300 })),
    ];
    const own = new Map<string, string | null>([
      ["adult", "g6x11"],
      ["kids", "g8x10"],
    ]);
    const out = splitSearchGroupBySizeGroup(searchGroup, rows, own, groups);
    const byName = Object.fromEntries(out.map((g) => [g.sizeGroupName, g]));
    expect(out.map((g) => g.sizeGroupName)).toEqual(["2X5", "6X11", "8X10", "11X1"]);
    expect(byName["6X11"].productIds).toEqual(["adult"]);
    expect(byName["6X11"].totalStock).toBe(60);
    expect(byName["6X11"].size_range).toBe("6-11");
    expect(byName["8X10"].productIds).toEqual(["kids"]);
    expect(byName["8X10"].totalStock).toBe(15);
    expect(byName["8X10"].variants.map((v) => v.id)).toEqual(["k8"]);
    expect(byName["11X1"].sizeCount).toBe(4);
    expect(byName["2X5"].productIds).toEqual(["adult"]);
    expect(byName["2X5"].representative.sale_price).toBe(400);
  });

  it("a product with sizes of one group stays one result", () => {
    const rows = ["8", "9", "10"].map((size) => ({ product_id: "kids", size, stock_qty: 2 }));
    const out = splitSearchGroupBySizeGroup(
      { ...searchGroup, productIds: ["kids"] },
      rows,
      new Map([["kids", "g8x10"]]),
      groups,
    );
    expect(out).toHaveLength(1);
    expect(out[0].sizeGroupName).toBe("8X10");
    expect(out[0].totalStock).toBe(6);
  });
});
