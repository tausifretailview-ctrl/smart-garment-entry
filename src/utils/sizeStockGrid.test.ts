import { describe, expect, it } from "vitest";
import { isLiveStockQuery } from "@/lib/liveStockRefresh";
import { SIZE_STOCK_GRID_QUERY_HEAD, buildSizeStockGrid, type SizeStockVariantRow } from "./sizeStockGrid";

const v = (color: string, size: string, qty: number, name = "PUL82", brand = "RLX"): SizeStockVariantRow => ({
  size,
  stock_qty: qty,
  color,
  products: { product_name: name, brand, image_url: null },
});

describe("buildSizeStockGrid", () => {
  it("one row per name + brand + colour; several barcodes of one size add up", () => {
    const grid = buildSizeStockGrid([
      v("TAN", "8", 10),
      v("BK", "4", 3),
      v("BK", "4", 8),
      v("BK", "4", 0),
      v("BK", "3", 1),
      v("PEACH", "3", 1),
    ]);
    expect(grid.sizes).toEqual(["3", "4", "8"]);
    expect(grid.rows.map((r) => [r.color, r.sizeStocks, r.totalStock])).toEqual([
      ["BK", { "4": 11, "3": 1 }, 12],
      ["PEACH", { "3": 1 }, 1],
      ["TAN", { "8": 10 }, 10],
    ]);
  });

  it("merges colour case and spaces into one row", () => {
    const grid = buildSizeStockGrid([v("PEACH", "3", 1), v(" peach ", "4", 2)]);
    expect(grid.rows).toHaveLength(1);
    expect(grid.rows[0].sizeStocks).toEqual({ "3": 1, "4": 2 });
    expect(grid.rows[0].totalStock).toBe(3);
  });

  it("skips variants without a product; a blank size shows under —", () => {
    const grid = buildSizeStockGrid([
      { size: "5", stock_qty: 4, color: "BK", products: null },
      v("BK", "", 7),
      v("BK", "5", "2" as unknown as number),
    ]);
    expect(grid.sizes).toEqual(["—", "5"]);
    expect(grid.rows[0].sizeStocks).toEqual({ "—": 7, "5": 2 });
    expect(grid.rows[0].totalStock).toBe(9);
  });

  it("is a live-stock screen, so a bill or purchase reloads it", () => {
    expect(isLiveStockQuery({ queryKey: [SIZE_STOCK_GRID_QUERY_HEAD, "org", ["p1"]] })).toBe(true);
  });
});
