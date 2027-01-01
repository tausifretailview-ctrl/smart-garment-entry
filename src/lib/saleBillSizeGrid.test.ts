import { describe, expect, it } from "vitest";
import { buildSimpleBill, buildSizeGrid, readSaleBillLinesView, saleBillLinesViewsFor, type SizeGridLine } from "./saleBillSizeGrid";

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

describe("Sale Bill simple view", () => {
  it("one row per item and rate, each colour a line with its sizes in size order", () => {
    const b = buildSimpleBill([
      line({ productName: "META", color: "BEG/BRN", size: "9", quantity: 2, salePrice: 624.4, mrp: 999, lineTotal: 1311.24 }),
      line({ productName: "META", color: "BEG/BRN", size: "7", quantity: 1, salePrice: 624.4, mrp: 999, lineTotal: 655.62 }),
      line({ productName: "META", color: "NAVY/SKY", size: "8", quantity: 1, salePrice: 624.4, mrp: 999, lineTotal: 655.62 }),
      line({ productId: "p2", productName: "GOKU", color: "BLACK", size: "5", quantity: 1, salePrice: 136.5, mrp: 210, lineTotal: 143.32, discountPercent: 5 }),
    ]);
    expect(b.rows).toHaveLength(2);
    const meta = b.rows[0];
    expect(meta.colours.map((c) => c.color)).toEqual(["BEG/BRN", "NAVY/SKY"]);
    expect(meta.colours[0].sizes.map((s) => [s.label, s.cell.qty])).toEqual([["7", 1], ["9", 2]]);
    expect(meta.totalQty).toBe(4);
    expect(meta.amount).toBe(2622.48);
    expect(meta.lineIds).toHaveLength(3);
    expect(b.rows[1].discountPercent).toBe(5);
    expect(b.totals.qty).toBe(5);
  });

  it("a different rate or Disc % of the same item is its own row; mixed Disc % inside one colour shows as null", () => {
    const b = buildSimpleBill([
      line({ color: "BLUE", size: "M", discountPercent: 0 }),
      line({ color: "RED", size: "M", discountPercent: 10 }),
      line({ color: "BLUE", size: "L", salePrice: 2000 }),
    ]);
    expect(b.rows).toHaveLength(3);
    const mixed = buildSimpleBill([line({ size: "M", discountPercent: 0 }), line({ size: "L", discountPercent: 5 })]);
    expect(mixed.rows).toHaveLength(1);
    expect(mixed.rows[0].discountPercent).toBeNull();
  });

  it("colours saved as separate products of one article join one row (M CLASSIC picture, 1 Jan 2027)", () => {
    const m = (over: Partial<SizeGridLine>) =>
      line({ productName: "M CLASSIC-WELCOME", mrp: 749, salePrice: 468.15, gstPercent: 5, lineTotal: 468.15, ...over });
    const o = (over: Partial<SizeGridLine>) =>
      line({ productName: "ORTHO H-DHL", color: "BLUE", mrp: 440, salePrice: 286, gstPercent: 5, lineTotal: 286, ...over });
    const b = buildSimpleBill([
      o({ productId: "oh1", size: "8" }),
      o({ productId: "oh1", size: "6" }),
      o({ productId: "oh2", size: "7" }),
      m({ productId: "mk", color: "KHAKI", size: "6" }),
      m({ productId: "mk", color: "KHAKI", size: "7" }),
      m({ productId: "mb", color: "BLACK", size: "6" }),
      m({ productId: "mn", color: "NAVY", size: "9" }),
      m({ productId: "mx", color: "NAVY", size: "9", mrp: 799 }),
    ]);
    expect(b.rows.map((r) => `${r.productName}|${r.mrp}|${r.totalQty}`)).toEqual([
      "ORTHO H-DHL|440|3",
      "M CLASSIC-WELCOME|749|4",
      "M CLASSIC-WELCOME|799|1",
    ]);
    expect(b.rows[0].colours).toHaveLength(1);
    expect(b.rows[0].colours[0].sizes.map((s) => s.label)).toEqual(["6", "7", "8"]);
    expect(b.rows[0].colours[0].gridKeys).toHaveLength(2);
    expect(b.rows[1].colours.map((c) => c.color)).toEqual(["KHAKI", "BLACK", "NAVY"]);
    expect(b.rows[1].amount).toBe(1872.6);
  });

  it("Simple is offered on the bill only when Settings picks it, and then replaces Size wise", () => {
    expect(readSaleBillLinesView({ sale_bill_lines_view: "simple" })).toBe("simple");
    expect(saleBillLinesViewsFor("barcode", "barcode").map((v) => v.id)).toEqual(["barcode", "size_grid"]);
    expect(saleBillLinesViewsFor("size_grid", "size_grid").map((v) => v.id)).toEqual(["barcode", "size_grid"]);
    expect(saleBillLinesViewsFor("simple", "simple").map((v) => v.id)).toEqual(["barcode", "simple"]);
    expect(saleBillLinesViewsFor("simple", "barcode").map((v) => v.id)).toEqual(["barcode", "simple"]);
  });
});

describe("Sale Bill rows grouped by article", () => {
  it("puts rows of one article together, articles in first-seen order (1946, 959 picture)", () => {
    const a = (over: Partial<SizeGridLine>) => line({ productName: "1946-RED CHIEF", productId: "r1946", color: "BLACK", ...over });
    const b = (over: Partial<SizeGridLine>) => line({ productName: "959-RED CHIEF", productId: "r959", color: "BLACK", ...over });
    const lines = [
      a({ size: "10", mrp: 2620, salePrice: 2620 }),
      b({ size: "9", mrp: 2695, salePrice: 2695 }),
      a({ size: "8", mrp: 2945, salePrice: 2945 }),
      b({ size: "7", mrp: 2795, salePrice: 2795 }),
      a({ productId: "r1946tan", productName: " 1946-red  chief", color: "TAN", size: "9", mrp: 2945, salePrice: 2945 }),
    ];
    const simple = buildSimpleBill(lines).rows.map((r) => `${r.productName.trim()}|${r.mrp}`);
    expect(simple).toEqual(["1946-RED CHIEF|2620", "1946-RED CHIEF|2945", "959-RED CHIEF|2695", "959-RED CHIEF|2795"]);
    const grid = buildSizeGrid(lines).rows.map((r) => r.productId);
    expect(grid).toEqual(["r1946", "r1946", "r1946tan", "r959", "r959"]);
  });
});
