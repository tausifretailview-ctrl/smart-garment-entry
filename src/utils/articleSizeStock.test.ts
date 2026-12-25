import { describe, expect, it } from "vitest";
import { articleNameOrFilter, buildArticleSizeStock, formatSizeQty } from "./articleSizeStock";

const r = (product_name: string, mrp: number, color: string, size: string, stock_qty: number) => ({ product_name, brand: "DHL", mrp, color, size, stock_qty });

describe("Stock Report → Article sizes", () => {
  it("article → MRP → colour, sizes as size/qty smallest first, colour and article totals", () => {
    const out = buildArticleSizeStock([
      r("DHL DOT", 280, "BLUE", "9", 2),
      r("DHL DOT", 280, "BLUE", "5", 7),
      r("DHL DOT", 280, "BLUE", "6", 9),
      r("DHL DOT", 280, "MAROON", "5", 3),
      r("DHL DOT", 280, "BLUE", "7", 0), // no stock in size 7: not shown
      r("Doctor Ortho", 300, "BLACK", "5", 14),
      r("Doctor Ortho", 250, "BLACK", "6", 1),
    ]);
    expect(out.articles.map((a) => a.article)).toEqual(["DHL DOT", "Doctor Ortho"]);
    const dot = out.articles[0];
    expect(dot.mrps).toHaveLength(1);
    expect(dot.mrps[0].colours.map((c) => [c.colour, formatSizeQty(c.sizes), c.total])).toEqual([
      ["BLUE", "5/7, 6/9, 9/2", 18],
      ["MAROON", "5/3", 3],
    ]);
    expect(dot.total).toBe(21);
    expect(out.articles[1].mrps.map((m) => m.mrp)).toEqual([250, 300]);
    expect(out.totalQty).toBe(36);
    expect(out.colourLines).toBe(4);
  });

  it("filters: hide zero-stock colours, qty between", () => {
    const rows = [r("A", 100, "RED", "6", 0), r("A", 100, "BLUE", "6", 5), r("A", 100, "BLACK", "7", 40)];
    expect(buildArticleSizeStock(rows).colourLines).toBe(3);
    expect(buildArticleSizeStock(rows, { hideZero: true }).articles[0].mrps[0].colours.map((c) => c.colour)).toEqual(["BLACK", "BLUE"]);
    expect(buildArticleSizeStock(rows, { qtyMin: 10, qtyMax: 50 }).articles[0].mrps[0].colours.map((c) => c.colour)).toEqual(["BLACK"]);
  });

  it("a product without sizes shows the qty alone", () => {
    expect(formatSizeQty([{ size: "None", qty: 12 }])).toBe("12");
  });
});

describe("buildArticleSizeStock look-alike names", () => {
  it("puts names that differ only by case, double spaces or a no-break space in one article", () => {
    const { articles } = buildArticleSizeStock([
      { product_name: "BINGO VELCRO 11X1", color: "Black", size: "11", mrp: 647.5, stock_qty: 5 },
      { product_name: "BINGO VELCRO 11X1 ", color: "White", size: "12", mrp: 682.5, stock_qty: 3 },
      { product_name: "bingo  velcro 11x1", color: "Black", size: "12", mrp: 647.5, stock_qty: 2 },
    ]);
    expect(articles).toHaveLength(1);
    expect(articles[0].article).toBe("BINGO VELCRO 11X1");
    expect(articles[0].total).toBe(10);
  });
});

describe("articleNameOrFilter", () => {
  it("builds one or-filter for several picked articles", () => {
    expect(
      articleNameOrFilter([
        { text: "PUL136", exact: true },
        { text: " 1990 ", exact: false },
        { text: "  ", exact: false },
      ]),
    ).toBe('product_name.ilike."PUL136",product_name.ilike."%1990%"');
  });
  it("quotes names with commas and drops double quotes", () => {
    expect(articleNameOrFilter([{ text: 'A,B "X"', exact: true }])).toBe('product_name.ilike."A,B X"');
  });
  it("is null when nothing is picked", () => {
    expect(articleNameOrFilter([])).toBeNull();
  });
});
