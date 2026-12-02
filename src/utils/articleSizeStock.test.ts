import { describe, expect, it } from "vitest";
import { buildArticleSizeStock, formatSizeQty } from "./articleSizeStock";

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
