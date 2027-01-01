import { describe, expect, it } from "vitest";
import { formatSearchMrpList, formatSearchMrpShort, formatSearchPriceRange, groupSaleBillSearchRows, isSaleWholesaleSearchOn } from "./saleBillWholesaleSearch";

const row = (id: string, productId: string, name: string, color: string, size: string, price: number, stock: number, range: string, sg: string) => ({
  product: { id: productId, product_name: name, brand: "WELCOME", category: "KIDS CROCS", product_type: "goods", size_group_id: sg, size_range: range },
  variant: { id, product_id: productId, size, color, sale_price: price, stock_qty: stock },
});

describe("Sale Bill wholesale search", () => {
  it("is off unless the setting is on", () => {
    expect(isSaleWholesaleSearchOn(undefined)).toBe(false);
    expect(isSaleWholesaleSearchOn({ sale_wholesale_search: true })).toBe(true);
  });

  it("joins one article's colours and size groups into one row (skipper Matrix 1-13 + 2-5)", () => {
    const groups = groupSaleBillSearchRows(
      [
        row("v1", "p113", "skipper Matrix", "OLIVE", "13", 418.15, 4, "1-13", "g113"),
        row("v2", "p25", "skipper Matrix", "OLIVE", "5", 405.65, 1, "2-5", "g25"),
        row("v3", "p113", "skipper Matrix", "carbon", "4", 436.9, 16, "1-13", "g113"),
        row("v4", "p113", "skipper Matrix", "carbon", "5", 436.9, 16, "1-13", "g113"),
      ],
      "skipper matr",
    );
    expect(groups).toHaveLength(1);
    const [g] = groups;
    expect(g.productIds).toEqual(["p113", "p25"]);
    expect(g.colors).toEqual(["OLIVE", "carbon"]);
    expect(g.totalStock).toBe(37);
    expect(g.sizeGroups.map((s) => [s.label, s.minPrice, s.maxPrice])).toEqual([
      ["1-13", 418.15, 436.9],
      ["2-5", 405.65, 405.65],
    ]);
    expect(g.first.variant.id).toBe("v3");
  });

  it("keeps different articles and services apart", () => {
    const svc = { product: { id: "s", product_name: "ALTER", product_type: "service" }, variant: { id: "sv", size: "Free", sale_price: 50 } };
    const groups = groupSaleBillSearchRows(
      [
        row("v1", "a", "COASTER", "RED", "6", 300, 2, "6-10", "g"),
        row("v2", "b", "Coaster Pro", "RED", "6", 400, 2, "6-10", "g"),
        svc,
        { ...svc, variant: { ...svc.variant, id: "sv2" } },
      ],
      "coaster",
    );
    expect(groups).toHaveLength(4);
  });

  it("formats a price or a range", () => {
    expect(formatSearchPriceRange(436.9, 436.9)).toBe("₹436.90");
    expect(formatSearchPriceRange(405.65, 436.9)).toBe("₹405.65–₹436.90");
    expect(formatSearchPriceRange(300, 300)).toBe("₹300");
  });

  it("lists the article's MRPs, lowest first, without blanks or repeats (1990: 2845, 2945)", () => {
    const r = (id: string, size: string, mrp: number | null) => {
      const x = row(id, "p1", "1990", "BLACK", size, 1700, 2, "6-9", "g1");
      return { ...x, variant: { ...x.variant, mrp } };
    };
    const [g] = groupSaleBillSearchRows([r("a", "7", 2945), r("b", "8", 2845), r("c", "9", 2945.0), r("d", "6", null)], "1990");
    expect(g.mrps).toEqual([2845, 2945]);
    expect(formatSearchMrpList(g.mrps)).toBe("MRP 2845, 2945");
    expect(formatSearchMrpList([1299.5])).toBe("MRP 1299.50");
    expect(formatSearchMrpList([])).toBe("");
    expect(formatSearchMrpShort([499.5, 549.5])).toBe("MRP 499.50, 549.50");
    expect(formatSearchMrpShort([419.5, 449.5, 499.5, 549.5, 584.5, 599.5])).toBe("MRP 419.50–599.50 · 6 MRPs");
    expect(formatSearchMrpShort([499.5, 549.5], true)).toBe("MRP 499.50–549.50");
    expect(formatSearchMrpShort([499.5], true)).toBe("MRP 499.50");
  });
});
