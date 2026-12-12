import { describe, expect, it } from "vitest";
import { buildSizeGrid, type SizeGridLine } from "./saleBillSizeGrid";
import { buildSizeGridOrderView, orderCellNote, orderTone } from "./saleBillSizeGridOrder";
import type { SaleOrderLineQty } from "./saleOrderInvoiceLink";

const line = (id: string, size: string, qty: number, extra: Partial<SizeGridLine> = {}): SizeGridLine => ({
  id, productId: "p1", variantId: `v-${size}`, barcode: `B${size}`, productName: "MR50", color: "BK", size, quantity: qty,
  salePrice: 499, mrp: 699, discountPercent: 0, gstPercent: 5, lineTotal: 499 * qty, hsnCode: "6403", ...extra,
});
const order = (size: string, qty: number, extra: Partial<SaleOrderLineQty> = {}): SaleOrderLineQty => ({
  variant_id: `v-${size}`, product_id: "p1", product_name: "MR50", barcode: `B${size}`, size, color: "BK",
  order_qty: qty, fulfilled_qty: 0, pending_qty: qty, ...extra,
});

describe("Sale Bill size grid with a sale order", () => {
  it("each size: green when the bill matches the order, red when short or extra", () => {
    const lines = [line("l7", "7", 2), line("l8", "8", 1), line("l9", "9", 4)];
    const grid = buildSizeGrid(lines);
    const view = buildSizeGridOrderView(grid, lines, [order("7", 2), order("8", 3), order("9", 3)]);
    const cells = view.cells[grid.rows[0].key];
    expect([cells["7"].tone, cells["8"].tone, cells["9"].tone]).toEqual(["match", "short", "extra"]);
    expect([cells["8"].required, cells["8"].billed]).toEqual([3, 1]);
    expect(orderCellNote(cells["8"])).toBe("Ordered 3 · billed 1 · 2 short");
    expect(orderCellNote(cells["9"])).toBe("Ordered 3 · billed 4 · 1 extra");
    expect(view.rows[grid.rows[0].key]).toEqual({ required: 8, billed: 7, tone: "short" });
    expect(view.totals).toEqual({ required: 8, billed: 7, tone: "short" });
  });

  it("everything as ordered: the row and the bill are green", () => {
    const lines = [line("l7", "7", 2), line("l8", "8", 3)];
    const grid = buildSizeGrid(lines);
    const view = buildSizeGridOrderView(grid, lines, [order("7", 2), order("8", 3)]);
    expect(view.rows[grid.rows[0].key].tone).toBe("match");
    expect(view.totals).toEqual({ required: 5, billed: 5, tone: "match" });
  });

  it("a size the order has but the bill not yet: '0 of N' in the article's row, with its column", () => {
    const lines = [line("l7", "7", 2)];
    const grid = buildSizeGrid(lines);
    const view = buildSizeGridOrderView(grid, lines, [order("7", 2), order("10", 4)]);
    expect(view.cells[grid.rows[0].key]["10"]).toMatchObject({ required: 4, billed: 0, tone: "short", orderOnly: true });
    expect(view.extraColumns).toEqual([{ key: "10", label: "10" }]);
    expect(view.totals).toEqual({ required: 6, billed: 2, tone: "short" });
  });

  it("an ordered article with no row on the bill is listed; a line not in the order is red", () => {
    const lines = [line("l7", "7", 2), line("x1", "M", 1, { productId: "p9", variantId: "v9", barcode: "B9", productName: "CAP", color: "" })];
    const grid = buildSizeGrid(lines);
    const view = buildSizeGridOrderView(grid, lines, [
      order("7", 2),
      order("9", 3, { variant_id: "w9", product_id: "p2", product_name: "MR60", barcode: "C9", color: "TAN" }),
      order("8", 1, { variant_id: "w8", product_id: "p2", product_name: "MR60", barcode: "C8", color: "TAN" }),
    ]);
    expect(view.notOnBill).toEqual([{ name: "MR60", color: "TAN", sizes: [{ size: "8", required: 1 }, { size: "9", required: 3 }], required: 4 }]);
    const cap = grid.rows.find((r) => r.productId === "p9")!;
    expect(view.cells[cap.key]["M"]).toMatchObject({ notInOrder: true, tone: "extra" });
    expect(orderCellNote(view.cells[cap.key]["M"])).toBe("Not in the sale order");
    expect(view.totals.tone).toBe("short");
  });

  it("part already delivered: the bill is matched against what is still to deliver", () => {
    const lines = [line("l7", "7", 1)];
    const grid = buildSizeGrid(lines);
    const view = buildSizeGridOrderView(grid, lines, [order("7", 3, { fulfilled_qty: 2, pending_qty: 1 })]);
    const cell = view.cells[grid.rows[0].key]["7"];
    expect([cell.required, cell.tone]).toEqual([1, "match"]);
    expect(orderCellNote(cell)).toBe("Ordered 3, delivered 2, to deliver 1 · billed 1 · matches");
  });

  it("two lines of one size (two scans) add up against the order", () => {
    const lines = [line("a", "7", 1), line("b", "7", 1)];
    const grid = buildSizeGrid(lines);
    const view = buildSizeGridOrderView(grid, lines, [order("7", 2)]);
    expect(view.cells[grid.rows[0].key]["7"]).toMatchObject({ billed: 2, tone: "match" });
  });

  it("tone", () => {
    expect([orderTone(2, 2), orderTone(3, 1), orderTone(1, 3)]).toEqual(["match", "short", "extra"]);
  });

  it("one article kept as several price lots: a size scanned from another lot still matches (SO/26-27/15)", () => {
    // Field Sales ordered 7510 BLACK 7-9 from lot p1 and size 10 from lot p2; 7511 6,7 from lot q1, 10 from q2.
    const o = (id: string, pid: string, name: string, size: string, qty = 1): SaleOrderLineQty => ({
      variant_id: `${pid}-${size}`, product_id: pid, product_name: name, barcode: `${pid}${size}`, size, color: "BLACK",
      order_qty: qty, fulfilled_qty: 0, pending_qty: qty,
    });
    const orderLines = [
      o("a", "p1", "7510", "8"), o("b", "p1", "7510", "9"), o("c", "p2", "7510 (1945)", "10"),
      o("d", "q1", "7511", "6"), o("e", "q1", "7511", "7"), o("f", "q2", "7511", "10"),
    ];
    // The bill shows name-style-brand-category and the scanned barcodes are of other lots.
    const b = (id: string, pid: string, name: string, size: string, rate: number): SizeGridLine =>
      line(id, size, 1, { productId: pid, variantId: `${pid}-${size}`, barcode: `${pid}${size}`, productName: name, color: "BLACK", salePrice: rate });
    const lines = [
      b("l8", "p1", "7510-GENTS-RED CHIEF-GENT'S SHOE LACE", "8", 1178.55),
      b("l9", "p1", "7510-GENTS-RED CHIEF-GENT'S SHOE LACE", "9", 1178.55),
      b("l10", "p3", "7510-GENTS-RED CHIEF-GENT'S SHOE LACE", "10", 1120.9),
      b("m6", "q3", "7511-GENTS-RED CHIEF-GENT'S SHOE MOC", "6", 1178.55),
      b("m10", "q3", "7511-GENTS-RED CHIEF-GENT'S SHOE MOC", "10", 1178.55),
    ];
    const grid = buildSizeGrid(lines);
    const view = buildSizeGridOrderView(grid, lines, orderLines);
    const all = Object.values(view.cells).flatMap((r) => Object.entries(r));
    expect(all.filter(([, c]) => c.notInOrder)).toEqual([]);
    const moc = grid.rows.find((r) => r.productId === "q3")!;
    expect(view.cells[moc.key]["6"]).toMatchObject({ required: 1, billed: 1, tone: "match" });
    expect(view.cells[moc.key]["10"]).toMatchObject({ required: 1, billed: 1, tone: "match" });
    // 7511 size 7 is ordered, not billed: "0 of 1" in the 7511 row.
    expect(view.cells[moc.key]["7"]).toMatchObject({ required: 1, billed: 0, orderOnly: true });
    expect(view.notOnBill).toEqual([]);
    expect(view.totals).toMatchObject({ required: 6, billed: 5, tone: "short" });
  });

  it("another article with the same size and colour is still not in the order", () => {
    const lines = [line("x", "8", 1, { productId: "z", variantId: "z8", barcode: "Z8", productName: "7599-GENTS-RED CHIEF", color: "BK" })];
    const view = buildSizeGridOrderView(buildSizeGrid(lines), lines, [order("8", 1, { product_name: "7510" })]);
    expect(Object.values(view.cells)[0]["8"]).toMatchObject({ notInOrder: true });
  });
});
