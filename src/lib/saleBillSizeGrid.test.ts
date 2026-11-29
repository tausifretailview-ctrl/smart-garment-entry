import { describe, expect, it } from "vitest";
import { buildSizeGrid, readSaleBillLinesView, type SizeGridLine } from "./saleBillSizeGrid";

let n = 0;
const line = (over: Partial<SizeGridLine>): SizeGridLine => ({
  id: `l${++n}`,
  productId: "p1",
  productName: "SHIRT-TEST",
  color: "BLUE",
  size: "M",
  quantity: 1,
  salePrice: 2650,
  mrp: 2650,
  discountPercent: 0,
  gstPercent: 18,
  lineTotal: 2650,
  hsnCode: "6205",
  ...over,
});

describe("Sale Bill size grid", () => {
  it("one row per article and colour, a column per size in size order, totals per size", () => {
    const g = buildSizeGrid([
      line({ size: "XL", quantity: 2, lineTotal: 5300 }),
      line({ size: "S", quantity: 3, lineTotal: 7950 }),
      line({ size: "M", quantity: 1, lineTotal: 2650 }),
      line({ size: "M", color: "RED", quantity: 4, lineTotal: 10600 }),
      line({ productId: "p2", productName: "JEANS", color: "", size: "32", quantity: 2, salePrice: 1500, mrp: 1500, lineTotal: 3000 }),
    ]);
    expect(g.columns.map((c) => c.label)).toEqual(["S", "M", "XL", "32"]);
    expect(g.rows.map((r) => [r.productName, r.color, r.totalQty, r.amount])).toEqual([
      ["SHIRT-TEST", "BLUE", 6, 15900],
      ["SHIRT-TEST", "RED", 4, 10600],
      ["JEANS", "", 2, 3000],
    ]);
    expect(g.rows[0].cells.S.qty).toBe(3);
    expect(g.rows[0].cells["32"]).toBeUndefined();
    expect(g.totals).toEqual({ bySize: { XL: 2, S: 3, M: 5, "32": 2 }, qty: 12, amount: 29500 });
  });

  it("a size priced differently is its own row, so a row's rate never changes another price", () => {
    const g = buildSizeGrid([line({ size: "M" }), line({ size: "XXL", salePrice: 2850, mrp: 2850, lineTotal: 2850 })]);
    expect(g.rows).toHaveLength(2);
    expect(g.rows.map((r) => r.salePrice)).toEqual([2650, 2850]);
  });

  it("the same size on two lines adds up and keeps both line ids; mixed Disc % / GST % show as mixed", () => {
    const a = line({ size: "L", quantity: 1, discountPercent: 5 });
    const b = line({ size: "L", quantity: 2, discountPercent: 10, gstPercent: 5 });
    const [row] = buildSizeGrid([a, b]).rows;
    expect(row.cells.L).toEqual({ qty: 3, lineIds: [a.id, b.id] });
    expect(row.discountPercent).toBeNull();
    expect(row.gstPercent).toBeNull();
    expect(row.lineIds).toEqual([a.id, b.id]);
  });

  it("lines without a size go under —, last; empty lines are left out", () => {
    const g = buildSizeGrid([line({ size: "" }), line({ size: "M" }), line({ productId: "", size: "S" })]);
    expect(g.columns.map((c) => c.key)).toEqual(["M", "—"]);
    expect(g.totals.qty).toBe(2);
  });

  it("the row key for the screen stays while its rate is typed", () => {
    const first = line({ id: "keep", size: "M" });
    const before = buildSizeGrid([first]).rows[0];
    const after = buildSizeGrid([{ ...first, salePrice: 4 }]).rows[0];
    expect(after.key).not.toBe(before.key);
    expect(after.reactKey).toBe(before.reactKey);
  });

  it("default view is barcode wise; Settings can choose the size grid", () => {
    expect(readSaleBillLinesView(null)).toBe("barcode");
    expect(readSaleBillLinesView({ sale_bill_lines_view: "nonsense" })).toBe("barcode");
    expect(readSaleBillLinesView({ sale_bill_lines_view: "size_grid" })).toBe("size_grid");
  });
});
