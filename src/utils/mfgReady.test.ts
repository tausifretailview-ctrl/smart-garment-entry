import { describe, expect, it } from "vitest";
import {
  readyBarcodeItems,
  readyDetailRows,
  readyDetailTotals,
  readySizeLabel,
  readyToPackLots,
  type ReadyVariantInfo,
} from "./mfgReady";

const variant = (id: string, size: string, over: Partial<ReadyVariantInfo> = {}): ReadyVariantInfo => ({
  id,
  barcode: `900${id}`,
  size,
  color: "Navy",
  mrp: 999,
  sale_price: 799,
  pur_price: 250,
  stock_qty: 10,
  products: { product_name: "Kurti", brand: "EZ", category: "Ladies", style: "K-1", color: null },
  ...over,
});

const size = (variantId: string, planned: number, cut: number, ready: number, s = "M") => ({
  variant_id: variantId,
  planned_qty: planned,
  cut_qty: cut,
  finished_qty: ready,
  variant: { size: s, color: "Navy", barcode: `900${variantId}` },
});

describe("readySizeLabel", () => {
  it("joins colour and size and shows a dash when both are empty", () => {
    expect(readySizeLabel({ color: "Navy", size: "M" })).toBe("Navy / M");
    expect(readySizeLabel({ color: null, size: "Free" })).toBe("Free");
    expect(readySizeLabel({ color: " ", size: "" })).toBe("—");
    expect(readySizeLabel(null)).toBe("—");
  });
});

describe("readyBarcodeItems", () => {
  it("gives one label line per size with the ready pieces and the product's own details", () => {
    const items = readyBarcodeItems("LOT-0002", [{ variant_id: "a", qty: 8 }, { variant_id: "b", qty: 12 }], [variant("a", "S"), variant("b", "M")]);
    expect(items).toEqual([
      {
        sku_id: "a", product_name: "Kurti", brand: "EZ", category: "Ladies", color: "Navy", style: "K-1", size: "S",
        sale_price: 799, mrp: 999, pur_price: 250, barcode: "900a", qty: 8, bill_number: "LOT-0002", supplier_code: "",
      },
      {
        sku_id: "b", product_name: "Kurti", brand: "EZ", category: "Ladies", color: "Navy", style: "K-1", size: "M",
        sale_price: 799, mrp: 999, pur_price: 250, barcode: "900b", qty: 12, bill_number: "LOT-0002", supplier_code: "",
      },
    ]);
  });

  it("adds two lines of one size, and leaves out a size with no piece or no product row", () => {
    const items = readyBarcodeItems(
      "LOT-1",
      [{ variant_id: "a", qty: 3 }, { variant_id: "a", qty: 2 }, { variant_id: "b", qty: 0 }, { variant_id: "gone", qty: 5 }],
      [variant("a", "S"), variant("b", "M")],
    );
    expect(items.map((i) => [i.sku_id, i.qty])).toEqual([["a", 5]]);
  });

  it("prints whole pieces only and falls back to the product's colour and blank prices as 0", () => {
    const items = readyBarcodeItems(
      "R",
      [{ variant_id: "a", qty: 4.999999 }],
      [variant("a", "S", { color: null, mrp: null, sale_price: null, pur_price: null, barcode: null, products: { product_name: null, brand: null, category: null, style: null, color: "Red" } })],
    );
    expect(items[0]).toMatchObject({ qty: 5, color: "Red", mrp: 0, sale_price: 0, pur_price: 0, barcode: "", product_name: "" });
  });
});

describe("readyDetailRows", () => {
  const sizes = [size("a", 10, 10, 8, "S"), size("b", 12, 12, 12, "M"), size("c", 5, 4, 0, "L")];
  const packings = [
    { status: "dispatched" as const, items: [{ variant_id: "a", qty: 5 }, { variant_id: "b", qty: 6 }] },
    { status: "packed" as const, items: [{ variant_id: "b", qty: 4 }] },
  ];

  it("shows ready, packed, dispatched and still to pack for every size of the lot", () => {
    const rows = readyDetailRows(sizes, packings, [variant("a", "S", { stock_qty: 3 }), variant("b", "M"), variant("c", "L")]);
    expect(rows.map((r) => [r.label, r.barcode, r.cut, r.ready, r.packed, r.dispatched, r.toPack, r.stockNow])).toEqual([
      ["Navy / S", "900a", 10, 8, 5, 5, 3, 3],
      ["Navy / M", "900b", 12, 12, 10, 6, 2, 10],
      ["Navy / L", "900c", 4, 0, 0, 0, 0, 10],
    ]);
    expect(rows[0]).toMatchObject({ mrp: 999, salePrice: 799, cost: 250 });
  });

  it("before Product Master is loaded it still shows the lot's own sizes, with stock and prices empty", () => {
    const rows = readyDetailRows(sizes, [], []);
    expect(rows[0]).toMatchObject({ label: "Navy / S", barcode: "900a", ready: 8, toPack: 8, stockNow: null, mrp: null, salePrice: null, cost: null });
  });

  it("never shows a negative to pack when more was packed than is ready", () => {
    const rows = readyDetailRows([size("a", 10, 10, 4)], [{ status: "packed", items: [{ variant_id: "a", qty: 6 }] }], []);
    expect(rows[0].toPack).toBe(0);
  });

  it("totals every column and values the ready pieces at their sale rate", () => {
    const rows = readyDetailRows(sizes, packings, [variant("a", "S"), variant("b", "M", { sale_price: null }), variant("c", "L")]);
    expect(readyDetailTotals(rows)).toEqual({ planned: 27, cut: 26, ready: 20, packed: 15, dispatched: 11, toPack: 5, saleValue: 6392 });
  });
});

describe("readyToPackLots", () => {
  const lot = (id: string, status: string, sizes: ReturnType<typeof size>[]) => ({
    id, lot_no: `LOT-${id}`, status, product: { product_name: `Kurti ${id}`, image_url: null }, sizes,
  });

  it("lists lots whose ready pieces are not all in cartons, with the sizes left", () => {
    const lots = [
      lot("3", "cut", [size("a", 10, 10, 8, "S"), size("b", 12, 12, 12, "M")]),
      lot("2", "finished", [size("c", 5, 5, 5, "L")]),
      lot("1", "finished", [size("d", 5, 5, 0, "XL")]),
      lot("0", "cancelled", [size("e", 5, 5, 5, "XL")]),
    ];
    const packings = [
      { lot_id: "3", items: [{ variant_id: "a", qty: 8 }, { variant_id: "b", qty: 2 }] },
      { lot_id: "2", items: [{ variant_id: "c", qty: 5 }] },
    ];
    expect(readyToPackLots(lots, packings)).toEqual([
      { lotId: "3", lotNo: "LOT-3", productName: "Kurti 3", imageUrl: null, ready: 20, packed: 10, toPack: 10, sizes: "Navy / M × 10" },
    ]);
  });

  it("with nothing packed every ready size shows", () => {
    const out = readyToPackLots([lot("9", "finished", [size("a", 4, 4, 4, "S"), size("b", 6, 6, 6, "M")])], []);
    expect(out[0]).toMatchObject({ ready: 10, packed: 0, toPack: 10, sizes: "Navy / S × 4, Navy / M × 6" });
  });
});
