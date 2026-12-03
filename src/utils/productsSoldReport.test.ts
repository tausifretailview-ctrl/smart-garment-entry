import { describe, expect, it } from "vitest";
import type { ProfitLine } from "./netProfitAnalysis";
import {
  buildProductsSold,
  filterProductsSold,
  NO_GROUP_LABEL,
  productsSoldPercents,
  productsSoldPrintHtml,
  productsSoldSheetRows,
  productsSoldShopSummary,
} from "./productsSoldReport";

function sale(p: Partial<ProfitLine>): ProfitLine {
  return {
    qty: 1,
    grossSales: 0,
    totalDiscounts: 0,
    roundOff: 0,
    netSales: 0,
    totalCOGS: 0,
    zeroCostQty: 0,
    sign: 1,
    returnQty: 0,
    returnAmount: 0,
    supplierId: null,
    supplierName: "Unknown Supplier",
    productId: "p1",
    productName: "JOHN PHILIPS",
    brand: "JOHN PHILIPS",
    category: "SHIRT",
    style: "JP-101",
    size: "40",
    color: null,
    hsn: null,
    productType: "goods",
    saleId: "s1",
    saleNumber: "POS/1",
    saleDate: "2026-12-01T10:00:00",
    customerId: null,
    customerName: "Walk-in",
    salesman: null,
    paymentMethod: "cash",
    ...p,
  };
}

function ret(p: Partial<ProfitLine>): ProfitLine {
  return sale({ qty: 0, sign: -1, ...p });
}

describe("productsSoldPercents", () => {
  it("matches the old software's JOHN PHILIPS line (MRP 3696, net 3597, cost 2301.08)", () => {
    const f = productsSoldPercents({ qty: 4, mrpValue: 3696, net: 3597, cost: 2301.08, zeroCostQty: 0 });
    expect(f.saving).toBe(99);
    expect(f.savingPct).toBe(2.68);
    expect(f.marginPct).toBe(36.03);
    expect(f.supplierMarginPct).toBe(37.74);
    expect(f.profit).toBe(1295.92);
  });

  it("gives 0 % when there is nothing to divide by", () => {
    const f = productsSoldPercents({ qty: 0, mrpValue: 0, net: 0, cost: 0, zeroCostQty: 0 });
    expect([f.savingPct, f.marginPct, f.supplierMarginPct]).toEqual([0, 0, 0]);
  });
});

describe("buildProductsSold", () => {
  const lines: ProfitLine[] = [
    sale({ qty: 2, grossSales: 1848, netSales: 1798.5, totalCOGS: 1150.54 }),
    sale({ qty: 2, grossSales: 1848, netSales: 1798.5, totalCOGS: 1150.54, saleId: "s2" }),
    sale({
      productId: "p2",
      productName: "ALLEN JEANS",
      category: "JEANS",
      style: null,
      barcode: "890100200",
      qty: 1,
      grossSales: 1999,
      netSales: 1799,
      totalCOGS: 0,
      zeroCostQty: 1,
    }),
    sale({ productId: "p3", productName: "BELT", category: null, style: "", qty: 1, grossSales: 300, netSales: 300, totalCOGS: 120 }),
  ];

  it("groups by category A–Z, products A–Z, with group and report totals", () => {
    const r = buildProductsSold(lines, "category");
    expect(r.groups.map((g) => g.name)).toEqual([NO_GROUP_LABEL, "JEANS", "SHIRT"]);
    const shirt = r.groups.find((g) => g.name === "SHIRT")!;
    expect(shirt.rows).toHaveLength(1);
    expect(shirt.rows[0]).toMatchObject({
      productName: "JOHN PHILIPS",
      code: "JP-101",
      qty: 4,
      mrpValue: 3696,
      net: 3597,
      cost: 2301.08,
      savingPct: 2.68,
      marginPct: 36.03,
      supplierMarginPct: 37.74,
    });
    expect(r.totals).toMatchObject({ qty: 6, mrpValue: 5995, net: 5696, cost: 2421.08, zeroCostQty: 1 });
  });

  it("uses the barcode when the product has no style", () => {
    const r = buildProductsSold(lines, "category");
    const jeans = r.groups.find((g) => g.name === "JEANS")!;
    expect(jeans.rows[0].code).toBe("890100200");
    expect(jeans.rows[0].zeroCostQty).toBe(1);
  });

  it("takes returns off qty, MRP, net and cost of the product returned", () => {
    const r = buildProductsSold(
      [
        ...lines.slice(0, 2),
        ret({ returnQty: 1, returnAmount: 899.25, returnMrp: 924, returnCOGS: 575.27 }),
      ],
      "category",
    );
    expect(r.groups[0].rows[0]).toMatchObject({ qty: 3, mrpValue: 2772, net: 2697.75, cost: 1725.81 });
  });

  it("uses the return amount as MRP when the return has no MRP", () => {
    const r = buildProductsSold(
      [lines[0], ret({ returnQty: 1, returnAmount: 800, returnCOGS: 500 })],
      "category",
    );
    expect(r.totals).toMatchObject({ qty: 1, mrpValue: 1048, net: 998.5 });
  });

  it("can group by brand or supplier", () => {
    expect(buildProductsSold(lines, "brand").groups.map((g) => g.name)).toEqual(["JOHN PHILIPS"]);
    expect(buildProductsSold(lines, "supplier").groups.map((g) => g.name)).toEqual(["Unknown Supplier"]);
  });

  it("search keeps matching products and re-adds the totals", () => {
    const r = filterProductsSold(buildProductsSold(lines, "category"), "jeans");
    expect(r.groups.map((g) => g.name)).toEqual(["JEANS"]);
    expect(r.totals).toMatchObject({ qty: 1, net: 1799 });
    expect(filterProductsSold(buildProductsSold(lines, "category"), "  ").groups).toHaveLength(3);
  });
});

describe("productsSoldShopSummary", () => {
  it("one line per shop and a grand total", () => {
    const a = buildProductsSold([sale({ qty: 4, grossSales: 3696, netSales: 3597, totalCOGS: 2301.08 })], "category");
    const b = buildProductsSold([sale({ qty: 1, grossSales: 1000, netSales: 900, totalCOGS: 500 })], "category");
    const s = productsSoldShopSummary([
      { shopId: "o1", shopName: "PRCM", report: a },
      { shopId: "o2", shopName: "PRCL", report: b },
    ]);
    expect(s.rows.map((r) => [r.shopName, r.qty, r.net])).toEqual([
      ["PRCM", 4, 3597],
      ["PRCL", 1, 900],
    ]);
    expect(s.totals).toMatchObject({ qty: 5, mrpValue: 4696, net: 4497, cost: 2801.08 });
  });
});

describe("Excel rows and printout", () => {
  const a = buildProductsSold([sale({ qty: 4, grossSales: 3696, netSales: 3597, totalCOGS: 2301.08 })], "category");
  const b = buildProductsSold([sale({ productName: "<B&W>", qty: 1, grossSales: 1000, netSales: 900, totalCOGS: 500 })], "category");
  const sections = [
    { shopId: "o1", shopName: "PRCM", report: a },
    { shopId: "o2", shopName: "PRCL", report: b },
  ];

  it("sheet: header, product, group total, shop total per shop, then all shops", () => {
    const rows = productsSoldSheetRows(sections, "Category");
    expect(rows[0].slice(0, 5)).toEqual(["Shop", "Category", "Product", "Code", "Qty"]);
    expect(rows[1]).toEqual(["PRCM", "SHIRT", "JOHN PHILIPS", "JP-101", 4, 3696, 3597, 99, 2.68, 2301.08, 36.03, 37.74]);
    expect(rows[2].slice(0, 2)).toEqual(["PRCM", "SHIRT total"]);
    expect(rows[3][0]).toBe("PRCM total");
    expect(rows.at(-1)?.slice(0, 1)).toEqual(["All shops total"]);
    expect(rows.at(-1)?.[6]).toBe(4497);
  });

  it("printout: shop summary for several shops, names escaped", () => {
    const html = productsSoldPrintHtml({ title: "Products Sold", period: "2026-12-03", groupLabel: "Category", sections });
    expect(html).toContain("Shop summary");
    expect(html).toContain("&lt;B&amp;W&gt;");
    expect(html).not.toContain("<B&W>");
    expect(html).toContain("3,597.00");
    expect(productsSoldPrintHtml({ title: "x", period: "p", groupLabel: "Category", sections: [sections[0]] })).not.toContain(
      "Shop summary",
    );
  });
});
