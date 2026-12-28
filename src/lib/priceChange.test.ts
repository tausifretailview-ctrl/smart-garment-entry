import { describe, expect, it } from "vitest";
import {
  applyQuickSet,
  barcodeItemsFromRows,
  mergePriceChangeRows,
  parsePrice,
  priceChangeRowFromVariant,
  priceChangeUpdate,
  saleAboveMrp,
  saleAtOrBelowCost,
} from "./priceChange";

const v = (over: Partial<Parameters<typeof priceChangeRowFromVariant>[0]> = {}) =>
  priceChangeRowFromVariant({
    id: "v1",
    product_id: "p1",
    barcode: "196",
    size: "M",
    color: "RED",
    stock_qty: 3,
    pur_price: 400,
    sale_price: 799,
    mrp: 999,
    products: { product_name: "ST KURTIS", brand: "PRC" },
    ...over,
  });

describe("price change helpers", () => {
  it("starts with old prices, blank new prices, labels = stock", () => {
    const r = v();
    expect(r.old_sale_price).toBe(799);
    expect(r.new_sale_price).toBe("");
    expect(r.label_qty).toBe("3");
    expect(v({ stock_qty: 0 }).label_qty).toBe("1");
  });

  it("only changed fields are saved", () => {
    const r = v();
    expect(priceChangeUpdate(r)).toBeNull();
    expect(priceChangeUpdate({ ...r, new_sale_price: "799" })).toBeNull();
    expect(priceChangeUpdate({ ...r, new_sale_price: "899" })).toEqual({ sale_price: 899 });
    expect(priceChangeUpdate({ ...r, new_mrp: "1199", new_sale_price: "" })).toEqual({ mrp: 1199 });
    expect(parsePrice("abc")).toBeNull();
    expect(parsePrice("10.555")).toBe(10.56);
  });

  it("does not add the same item twice; new items go on top", () => {
    const a = v();
    const b = v({ id: "v2", sale_price: 899 });
    const first = mergePriceChangeRows([], [a]);
    const second = mergePriceChangeRows(first.rows, [a, b]);
    expect(second.added).toBe(1);
    expect(second.rows.map((r) => r.variant_id)).toEqual(["v2", "v1"]);
  });

  it("set for all rows", () => {
    const rows = [v(), v({ id: "v2", pur_price: 0 })];
    expect(applyQuickSet(rows, "sale_set", 650).map((r) => r.new_sale_price)).toEqual(["650", "650"]);
    expect(applyQuickSet(rows, "sale_pct_on_cost", 50).map((r) => r.new_sale_price)).toEqual(["600", ""]);
    expect(applyQuickSet(rows, "sale_pct_change", -10)[0].new_sale_price).toBe("719");
    expect(applyQuickSet(rows, "sale_pct_off_mrp", 20)[0].new_sale_price).toBe("799");
    expect(applyQuickSet(rows, "mrp_set", 1099)[0].new_mrp).toBe("1099");
  });

  it("warnings for above MRP and at/below cost", () => {
    expect(saleAboveMrp({ ...v(), new_sale_price: "1000" })).toBe(true);
    expect(saleAtOrBelowCost({ ...v(), new_sale_price: "400" })).toBe(true);
    expect(saleAtOrBelowCost(v())).toBe(false);
  });

  it("barcode items carry new prices and skip rows with 0 labels", () => {
    const items = barcodeItemsFromRows([
      { ...v(), new_sale_price: "899", label_qty: "2" },
      { ...v({ id: "v2" }), label_qty: "0" },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ sku_id: "v1", sale_price: 899, mrp: 999, qty: 2, barcode: "196" });
  });
});
