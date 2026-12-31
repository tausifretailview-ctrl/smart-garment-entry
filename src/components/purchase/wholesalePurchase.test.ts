import { describe, expect, it } from "vitest";
import { buildMatrixItems, buildMatrixLayout } from "./PurchaseColourSizeMatrixDialog";
import { buildSizeWiseRows } from "./PurchaseSizeWiseView";
import { buildStockByColorSize, stockKey } from "@/utils/stockByColorSize";
import { mergePurchaseSearchByName, purchaseGroupTierFilter } from "@/utils/purchaseProductSearchGroup";
import { readWholesalePurchaseOptions } from "@/utils/wholesalePurchaseOptions";

const v = (id: string, color: string, size: string, extra: Record<string, unknown> = {}) => ({
  id,
  color,
  size,
  pur_price: 100,
  sale_price: 150,
  mrp: 200,
  product_id: "p1",
  size_group_id: "g1",
  ...extra,
});

describe("wholesale options", () => {
  it("are all off by default and read per key", () => {
    expect(readWholesalePurchaseOptions(undefined)).toEqual({
      matrixQtyWindow: false,
      sizeWiseView: false,
      searchNameOnly: false,
      hideCategoryStyleBrand: false,
      manualBarcodeEdit: false,
    });
    expect(readWholesalePurchaseOptions({ wholesale_size_wise_view: true }).sizeWiseView).toBe(true);
  });
});

describe("colour × size window", () => {
  const variants = [v("a", "NAVY", "8"), v("b", "NAVY", "6"), v("c", "BLACK", "6")];

  it("puts sizes down (sorted) and colours across", () => {
    const { rows, colors } = buildMatrixLayout(variants);
    expect(rows.map((r) => r.size)).toEqual(["6", "8"]);
    expect(colors).toEqual(["NAVY", "BLACK"]);
  });

  it("gives existing sizes, new colour+size boxes and typed prices", () => {
    const { rows, colors } = buildMatrixLayout(variants);
    const items = buildMatrixItems({
      variants,
      rows,
      colors,
      qty: { "g1|6::NAVY": "2", "g1|8::BLACK": "3", "g1|8::NAVY": "0" },
      prices: { pur: "110" },
    });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ qty: 2, variant: { id: "b", pur_price: 110, sale_price: 150 } });
    expect(items[1].qty).toBe(3);
    expect(items[1].variant).toMatchObject({ isCustomSize: true, color: "BLACK", size: "8", product_id: "p1", pur_price: 110 });
  });

  it("sums live stock over every rate of a colour + size", () => {
    const stock = buildStockByColorSize([
      { color: "navy", size: "6", stock_qty: 2 },
      { color: "NAVY ", size: "6", stock_qty: -1 },
      { color: null, size: "7", stock_qty: 4, products: { color: "RED" } },
    ]);
    expect(stock[stockKey("NAVY", "6")]).toBe(1);
    expect(stock[stockKey("RED", "7")]).toBe(4);
  });
});

describe("size wise bill rows", () => {
  const line = (temp_id: string, color: string, size: string, qty: number, pur = 100) => ({
    temp_id,
    product_id: "p1",
    product_name: "CAMP",
    size,
    color,
    qty,
    pur_price: pur,
    sale_price: 150,
    mrp: 200,
    gst_per: 5,
    discount_percent: 0,
    line_total: qty * pur,
  });

  it("one row per product and rate, colours on their own line, sizes sorted", () => {
    const rows = buildSizeWiseRows([
      line("1", "GREY", "9", 2),
      line("2", "GREY", "6", 1),
      line("3", "NAVY", "7", 1),
      line("4", "GREY", "6", 1, 120),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0].qty).toBe(4);
    expect(rows[0].total).toBe(400);
    expect(rows[0].colours.map((c) => c.color)).toEqual(["GREY", "NAVY"]);
    expect(rows[0].colours[0].cells.map((c) => c.size)).toEqual(["6", "9"]);
    expect(rows[1].pur_price).toBe(120);
  });

  it("each entry of the same product gets its own Sr no (Sweet Heart BEIGE twice)", () => {
    const sizes = ["5", "6", "7"];
    const entry = (prefix: string, colour: string, key?: string) =>
      sizes.map((s) => ({ ...line(`${prefix}${s}`, colour, s, 8), entry_key: key }));
    const inSession = buildSizeWiseRows([...entry("a", "MINT", "e1"), ...entry("b", "BEIGE", "e2"), ...entry("c", "BEIGE", "e3")]);
    expect(inSession).toHaveLength(3);
    expect(inSession.map((r) => r.qty)).toEqual([24, 24, 24]);
    expect(inSession[2].colours[0].cells.map((c) => c.size)).toEqual(sizes);
    expect(new Set(inSession.map((r) => r.rowKey)).size).toBe(3);

    // Bill opened for edit (no entry key): a size that repeats starts the next entry.
    const reopened = buildSizeWiseRows([...entry("b", "BEIGE"), ...entry("c", "BEIGE")]);
    expect(reopened).toHaveLength(2);
    expect(reopened[0].colours[0].cells.map((c) => c.size)).toEqual(sizes);

    // Same product later on the bill, after another product: its own row.
    const apart = buildSizeWiseRows([line("1", "GREY", "6", 1), { ...line("2", "RED", "6", 1), product_id: "p2" }, line("3", "NAVY", "7", 1)]);
    expect(apart).toHaveLength(3);
  });
});

describe("search shows product name only", () => {
  const base = { brand: "", style: "", color: "", size: "", barcode: "", sale_price: 0 };

  it("merges rows of one name and MRP with all their products and no rate tier", () => {
    const merged = mergePurchaseSearchByName([
      { ...base, id: "1", product_id: "p1", product_name: "PACER", pur_price: 1, mrp: 1575, rateTier: { pur: 1, sale: 2 } },
      { ...base, id: "2", product_id: "p2", product_name: "Pacer ", pur_price: 1, mrp: 1575, groupedProductIds: ["p2", "p3"] },
      { ...base, id: "3", product_id: "p4", product_name: "PACER KIDS", pur_price: 1, mrp: 999 },
    ]);
    expect(merged.map((r) => r.product_name)).toEqual(["PACER", "PACER KIDS"]);
    expect(merged[0].groupedProductIds).toEqual(["p1", "p2", "p3"]);
    expect(merged[0].rateTier).toBeUndefined();
    expect(merged[0].groupedMrpTierCount).toBeUndefined();
    expect([merged[0].mrpMin, merged[0].mrpMax]).toEqual([1575, 1575]);
    expect(merged[0].groupedVariantCount).toBeGreaterThan(1);
  });

  it("gives one line per MRP, lowest first, each opening only its MRP (1990: 2845 / 2945)", () => {
    const merged = mergePurchaseSearchByName([
      { ...base, id: "1", product_id: "p1", product_name: "1990", pur_price: 1, mrp: 2945 },
      { ...base, id: "2", product_id: "p9", product_name: "Hybrid-113", pur_price: 1, mrp: 999 },
      { ...base, id: "3", product_id: "p2", product_name: "1990", pur_price: 1, mrp: 2845 },
    ]);
    expect(merged.map((r) => [r.product_name, r.mrp])).toEqual([
      ["1990", 2845],
      ["1990", 2945],
      ["Hybrid-113", 999],
    ]);
    expect(merged[0].groupedMrpTierCount).toBe(2);
    expect(purchaseGroupTierFilter(merged[0])).toEqual({ mrp: 2845 });
    expect(purchaseGroupTierFilter(merged[2])).toBeUndefined();
  });

  it("gives one line per Buy rate of the same name and MRP, each opening only that rate", () => {
    const merged = mergePurchaseSearchByName([
      { ...base, id: "1", product_id: "p1", product_name: "PFG07", pur_price: 303, mrp: 499.5 },
      { ...base, id: "2", product_id: "p2", product_name: "PFG07", pur_price: 333, mrp: 499.5 },
      { ...base, id: "3", product_id: "p3", product_name: "PFG07", pur_price: 303, mrp: 499.5 },
    ]);
    expect(merged.map((r) => r.pur_price)).toEqual([303, 333]);
    expect(merged[0].groupedProductIds).toEqual(["p1", "p3"]);
    expect(merged[0].groupedRateTierCount).toBe(2);
    expect(purchaseGroupTierFilter(merged[1])).toEqual({ pur: 333 });
  });

  it("keeps one line per brand of the same name and MRP (JINDAL 4011)", () => {
    const merged = mergePurchaseSearchByName([
      { ...base, id: "1", product_id: "p1", product_name: "4011", brand: "LAKHANI", pur_price: 1, mrp: 2545 },
      { ...base, id: "2", product_id: "p2", product_name: "4011", brand: "RED CHIEF", pur_price: 1, mrp: 2545 },
      { ...base, id: "3", product_id: "p3", product_name: "4011", brand: "lakhani ", pur_price: 1, mrp: 2545 },
    ]);
    expect(merged.map((r) => r.brand)).toEqual(["LAKHANI", "RED CHIEF"]);
    expect(merged[0].groupedProductIds).toEqual(["p1", "p3"]);
    expect(merged[1].groupedProductIds).toEqual(["p2"]);
    expect(merged[0].groupedMrpTierCount).toBeUndefined();
  });
});
