import { describe, expect, it } from "vitest";
import { addScannedItem, deltasByItem, stockAfter, type ScanAdjustItem, type ScanAdjustLine } from "./stockAdjustScanLines";

const item = (id: string, stock = 5): ScanAdjustItem => ({
  id,
  barcode: `B${id}`,
  size: "M",
  color: null,
  stock_qty: stock,
  sale_price: 499,
  mrp: 599,
  products: { product_name: `Shirt ${id}`, brand: null },
});

describe("stock adjustment scan lines", () => {
  it("adds 1 to the same item scanned again with the same Add/Less, newest on top", () => {
    let lines: ScanAdjustLine[] = [];
    lines = addScannedItem(lines, item("a"), "add", "");
    lines = addScannedItem(lines, item("b"), "add", "");
    lines = addScannedItem(lines, item("a"), "add", "");
    expect(lines.map((l) => [l.item.id, l.qty])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
  });

  it("keeps Add and Less of one item on separate lines and nets them on save", () => {
    let lines: ScanAdjustLine[] = [];
    lines = addScannedItem(lines, item("a"), "add", "found");
    lines = addScannedItem(lines, item("a"), "add", "found");
    lines = addScannedItem(lines, item("a"), "less", "damaged");
    expect(lines).toHaveLength(2);
    expect(deltasByItem(lines)).toEqual([{ itemId: "a", delta: 1, reasons: ["damaged", "found"] }]);
  });

  it("leaves out items whose Add and Less cancel, and shows new stock", () => {
    let lines: ScanAdjustLine[] = [];
    lines = addScannedItem(lines, item("a", 3), "add", "");
    lines = addScannedItem(lines, item("a", 3), "less", "");
    expect(deltasByItem(lines)).toEqual([]);
    const less = lines.find((l) => l.direction === "less")!;
    expect(stockAfter({ ...less, qty: 5 })).toBe(-2);
  });
});
