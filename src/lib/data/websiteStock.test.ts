import { describe, expect, it } from "vitest";
import { summariseWebsiteStock } from "./websiteStock";

const v = (id: string, product_id: string, size: string, stock_qty: number) => ({ id, product_id, size, color: null, stock_qty });

describe("website stock", () => {
  it("counts the listings with stock and their pieces; sold-out listings apart", () => {
    const summary = summariseWebsiteStock(
      [
        { id: "w1", product_id: "p1", variant_id: null },
        { id: "w2", product_id: "p2", variant_id: null },
        { id: "w3", product_id: "p3", variant_id: "v31" }, // one size only
        { id: "w4", product_id: "gone", variant_id: null }, // product deleted: not on the store
      ],
      [
        { id: "p1", product_name: "COTTON SHIRT", brand: "ACME" },
        { id: "p2", product_name: "DENIM JEANS", brand: "LEVIS" },
        { id: "p3", product_name: "KURTA", brand: null },
      ],
      [
        v("v11", "p1", "M", 3), v("v12", "p1", "L", 0), v("v13", "p1", "XL", -1),
        v("v21", "p2", "32", 0), v("v22", "p2", "34", 0),
        v("v31", "p3", "S", 7), v("v32", "p3", "M", 0),
      ],
    );
    expect(summary.inStock).toBe(2);
    expect(summary.soldOut).toBe(1);
    expect(summary.pieces).toBe(10);
    expect(summary.rows.map((r) => [r.name, r.qty, r.soldOut])).toEqual([
      ["KURTA", 7, false],
      ["COTTON SHIRT", 3, false],
      ["DENIM JEANS", 0, true],
    ]);
    // A negative size does not take pieces off the others.
    expect(summary.rows[1].sizes).toEqual([{ label: "M", qty: 3 }, { label: "L", qty: 0 }, { label: "XL", qty: -1 }]);
    // The one-size listing shows only that size.
    expect(summary.rows[0].sizes).toEqual([{ label: "S", qty: 7 }]);
  });

  it("a product with no sizes at all counts as sold out", () => {
    const s = summariseWebsiteStock([{ id: "w1", product_id: "p1", variant_id: null }], [{ id: "p1", product_name: "BAG", brand: null }], []);
    expect(s.rows[0].soldOut).toBe(true);
    expect(s.inStock).toBe(0);
  });
});
