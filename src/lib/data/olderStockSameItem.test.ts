import { describe, expect, it } from "vitest";
import {
  boughtOnByVariant,
  isOlderStockHintOn,
  olderStockForLine,
  type OlderStockData,
  type OlderStockVariantRow,
} from "./olderStockSameItem";

const v = (id: string, extra: Partial<OlderStockVariantRow> = {}): OlderStockVariantRow => ({
  id, product_id: "p1", barcode: `B-${id}`, size: "41", color: "TAN", stock_qty: 3, mrp: 479, sale_price: 344.88,
  created_at: "2026-01-01T00:00:00Z", ...extra,
});

// The salesman scans the new barcode (bought 20 Nov); the same item was bought in June and August.
const data: OlderStockData = {
  variants: [
    v("new", { stock_qty: 4 }),
    v("june", { stock_qty: 2, mrp: 449, sale_price: 320 }),
    v("aug", { stock_qty: 3 }),
    v("other-size", { size: "42" }),
    v("other-colour", { color: "BLACK" }),
    v("sold-out", { stock_qty: 0 }),
    v("other-product", { product_id: "p2" }),
  ],
  batches: [
    { variant_id: "new", purchase_date: "2026-11-20T10:00:00Z", quantity: 4 },
    { variant_id: "june", purchase_date: "2026-06-12T10:00:00Z", quantity: 2 },
    { variant_id: "aug", purchase_date: "2026-08-02T10:00:00Z", quantity: 3 },
    { variant_id: "other-size", purchase_date: "2026-05-01T00:00:00Z", quantity: 3 },
    { variant_id: "other-colour", purchase_date: "2026-05-01T00:00:00Z", quantity: 3 },
    { variant_id: "sold-out", purchase_date: "2026-04-01T00:00:00Z", quantity: 0 },
  ],
  godownStock: [{ variant_id: "aug", godown_id: "g1", qty: 2 }],
  godowns: [{ id: "g1", name: "Back Godown" }],
};
const line = { id: "row-1", productId: "p1", variantId: "new", size: "41", color: "tan" };

describe("Sale Bill: older stock of the same item", () => {
  it("lists older barcodes of the same product, size and colour with stock, oldest first", () => {
    const opts = olderStockForLine(line, data, "2026-11-29");
    expect(opts.map((o) => o.barcode)).toEqual(["B-june", "B-aug"]);
    expect(opts[0]).toMatchObject({ boughtOn: "2026-06-12", ageDays: 170, olderByDays: 161, stockLeft: 2, shopQty: 2, mrp: 449, salePrice: 320 });
    // 3 pieces: 2 in the back godown, 1 in the shop.
    expect(opts[1]).toMatchObject({ stockLeft: 3, shopQty: 1, places: [{ name: "Back Godown", qty: 2 }] });
  });

  it("nothing for the oldest barcode itself, a line without a barcode, or newer barcodes", () => {
    expect(olderStockForLine({ ...line, variantId: "june" }, data, "2026-11-29")).toEqual([]);
    expect(olderStockForLine({ ...line, variantId: null }, data, "2026-11-29")).toEqual([]);
    expect(olderStockForLine({ ...line, variantId: "aug" }, data, "2026-11-29").map((o) => o.barcode)).toEqual(["B-june"]);
  });

  it("stock this bill already takes is not offered again", () => {
    const onBill = (id: string) => (id === "june" ? 2 : id === "aug" ? 1 : 0);
    const opts = olderStockForLine(line, data, "2026-11-29", onBill);
    expect(opts.map((o) => o.barcode)).toEqual(["B-aug"]);
    expect(opts[0]).toMatchObject({ stockLeft: 2, shopQty: 0 });
  });

  it("purchase date: oldest lot still in stock; barcodes without lots use when they were made", () => {
    expect(
      boughtOnByVariant([
        { variant_id: "x", purchase_date: "2026-01-05", quantity: 0 },
        { variant_id: "x", purchase_date: "2026-03-05", quantity: 2 },
        { variant_id: "y", purchase_date: "2026-02-01", quantity: 0 },
      ]),
    ).toEqual({ x: "2026-03-05", y: "2026-02-01" });
    const opening: OlderStockData = { ...data, batches: data.batches.filter((b) => b.variant_id === "new"), variants: [v("new"), v("opening", { created_at: "2025-12-01T00:00:00Z" })] };
    expect(olderStockForLine(line, opening, "2026-11-29").map((o) => o.barcode)).toEqual(["B-opening"]);
  });

  it("is on unless Settings turns it off", () => {
    expect(isOlderStockHintOn(null)).toBe(true);
    expect(isOlderStockHintOn({})).toBe(true);
    expect(isOlderStockHintOn({ sale_older_stock_hint: false })).toBe(false);
  });
});
