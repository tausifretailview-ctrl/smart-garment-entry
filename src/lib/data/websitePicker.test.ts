import { describe, expect, it } from "vitest";
import {
  fetchAllRowsParallel,
  matchesCatalogueStockFilter,
  pickInStockProducts,
  type WebsitePickerProduct,
  type WebsitePickerVariant,
} from "./websitePicker";

const product = (id: string, name: string): WebsitePickerProduct => ({
  id, product_name: name, brand: null, category: null, image_url: null, default_sale_price: 100,
});
const variant = (id: string, productId: string, size: string, qty: number): WebsitePickerVariant => ({
  id, product_id: productId, sale_price: 100, stock_qty: qty, size, color: null, barcode: `B${id}`,
});

describe("website Add products loader", () => {
  it("reads every page: the count from the first page, the rest side by side", async () => {
    const all = Array.from({ length: 2350 }, (_, i) => i);
    const calls: Array<{ from: number; withCount: boolean }> = [];
    const rows = await fetchAllRowsParallel<number>((withCount) => ({
      range: async (from, to) => {
        calls.push({ from, withCount });
        return { data: all.slice(from, to + 1), error: null, count: withCount ? all.length : null };
      },
    }), 1000);
    expect(rows).toEqual(all);
    expect(calls.map((c) => c.from).sort((a, b) => a - b)).toEqual([0, 1000, 2000]);
    expect(calls.filter((c) => c.withCount)).toHaveLength(1);
  });

  it("rows added after the count are still read; no count reads page by page", async () => {
    const all = Array.from({ length: 2000 }, (_, i) => i);
    const rows = await fetchAllRowsParallel<number>((withCount) => ({
      range: async (from, to) => ({ data: all.slice(from, to + 1), error: null, count: withCount ? 1500 : null }),
    }), 1000);
    expect(rows).toHaveLength(2000);
    const noCount = await fetchAllRowsParallel<number>(() => ({
      range: async (from, to) => ({ data: all.slice(from, to + 1), error: null }),
    }), 1000);
    expect(noCount).toHaveLength(2000);
  });

  it("lists products with stock (and ones with no variants), sorted; sizes of pieces in stock only", () => {
    const data = pickInStockProducts(
      [product("p2", "ZARA KURTA"), product("p1", "ANARKALI"), product("p3", "OUT ONE"), product("p4", "NO VARIANTS")],
      [variant("v1", "p1", "M", 2), variant("v2", "p1", "L", 0), variant("v3", "p2", "S", 1), variant("v4", "p3", "M", 0)],
    );
    expect(data.products.map((p) => p.id)).toEqual(["p1", "p4", "p2"]);
    expect(data.stock.p1).toEqual({ qty: 2, price: 100 });
    expect(data.stock.p3).toBeUndefined();
    expect(data.labels.p1.sizesLabel).toBe("M");
    // Barcodes window: only the sizes in stock.
    expect(data.variants?.p1.map((v) => v.id)).toEqual(["v1"]);
  });

  it("catalogue stock filter", () => {
    expect(matchesCatalogueStockFilter(3, "in_stock")).toBe(true);
    expect(matchesCatalogueStockFilter(0, "in_stock")).toBe(false);
    expect(matchesCatalogueStockFilter(undefined, "out_of_stock")).toBe(true);
    expect(matchesCatalogueStockFilter(-1, "out_of_stock")).toBe(true);
    expect(matchesCatalogueStockFilter(0, "all")).toBe(true);
  });
});
