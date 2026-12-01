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
});
