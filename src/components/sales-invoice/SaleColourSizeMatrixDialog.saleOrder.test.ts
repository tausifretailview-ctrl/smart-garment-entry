import { describe, expect, it } from "vitest";
import { buildMatrixLayout } from "@/components/purchase/PurchaseColourSizeMatrixDialog";
import { cellKey } from "@/components/purchase/PurchaseColourSizeMatrixDialog";
import {
  buildSaleMatrixItems,
  newColourBoxes,
  newSizeBoxes,
  saleMatrixNewCell,
  type SaleMatrixVariant,
} from "./SaleColourSizeMatrixDialog";

const v = (id: string, size: string, color: string, extra: Partial<SaleMatrixVariant> = {}): SaleMatrixVariant =>
  ({ id, size, color, size_group_id: "g1", sale_price: 300, mrp: 500, stock_qty: 4, product_id: "p1", ...extra }) as SaleMatrixVariant;

describe("Sale Order size window (matrix) new sizes and colours", () => {
  const variants = [v("a", "S", "RED"), v("b", "M", "RED"), v("c", "S", "BLUE")];

  it("a colour + size with no line becomes a 0-stock custom box only when fillMissing", () => {
    const { rows, colors } = buildMatrixLayout(variants);
    const mRow = rows.find((r) => r.size === "M")!;
    const qty = { [cellKey(mRow.key, "BLUE")]: "2" };
    expect(buildSaleMatrixItems({ variants, rows, colors, qty, groupRates: {} })).toHaveLength(0);
    const items = buildSaleMatrixItems({ variants, rows, colors, qty, groupRates: {}, fillMissing: true });
    expect(items).toHaveLength(1);
    expect(items[0].qty).toBe(2);
    expect(items[0].variant.isCustomSize).toBe(true);
    expect(String(items[0].variant.id).startsWith("custom-")).toBe(true);
    expect(items[0].variant).toMatchObject({ size: "M", color: "BLUE", stock_qty: 0, sale_price: 300 });
  });

  it("typed group rate goes on new boxes too", () => {
    const { rows, colors } = buildMatrixLayout(variants);
    const mRow = rows.find((r) => r.size === "M")!;
    const items = buildSaleMatrixItems({
      variants, rows, colors, qty: { [cellKey(mRow.key, "BLUE")]: "1" }, groupRates: { g1: "275" }, fillMissing: true,
    });
    expect(items[0].variant.sale_price).toBe(275);
  });

  it("new size gives one box per colour; new colour gives every size", () => {
    const sizes = newSizeBoxes("xl", ["RED", "BLUE"], "g1", variants[0]);
    expect(sizes.map((s) => `${s.size}/${s.color}`)).toEqual(["XL/RED", "XL/BLUE"]);
    expect(sizes.every((s) => s.isCustomSize && s.stock_qty === 0)).toBe(true);
    const cols = newColourBoxes("green", variants);
    expect(cols.map((s) => s.size).sort()).toEqual(["M", "S"]);
    expect(cols.every((s) => s.color === "GREEN")).toBe(true);
    expect(newSizeBoxes("  ", ["RED"], null)).toEqual([]);
  });

  it("saleMatrixNewCell copies the price of the colour's own line in that group", () => {
    const cell = saleMatrixNewCell([v("a", "S", "RED", { sale_price: 410 }), v("c", "S", "BLUE")], { size: "M", groupId: "g1" }, "RED");
    expect(cell.sale_price).toBe(410);
  });
});
