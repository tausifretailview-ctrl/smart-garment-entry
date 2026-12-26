import { describe, expect, it } from "vitest";
import { isMissingSizeBox, withMissingGroupSizes } from "./saleMissingSizes";
import { buildSaleMatrixItems } from "@/components/sales-invoice/SaleColourSizeMatrixDialog";
import { buildMatrixLayout } from "@/components/purchase/PurchaseColourSizeMatrixDialog";

const cell = (id: string, size: string, color = "BLACK", stock = 2) => ({
  id,
  size,
  color,
  barcode: id,
  sale_price: 699,
  mrp: 999,
  stock_qty: stock,
  variant_ids: [id],
});

describe("Sale Bill size window: sizes of the size group never imported", () => {
  it("adds 8 and 9 of a 6-10 group as 0-stock boxes, in size order", () => {
    const out = withMissingGroupSizes([cell("a", "6"), cell("b", "7"), cell("c", "10")], {
      fallbackProductId: "p1",
      groupOfProduct: () => "g610",
      groupSizes: (id) => (id === "g610" ? ["6", "7", "8", "9", "10"] : null),
    });
    expect(out.map((c) => c.size)).toEqual(["6", "7", "8", "9", "10"]);
    const missing = out.filter(isMissingSizeBox);
    expect(missing.map((c) => [c.size, c.stock_qty, c.product_id, c.size_group_id])).toEqual([
      ["8", 0, "p1", "g610"],
      ["9", 0, "p1", "g610"],
    ]);
  });

  it("each colour gets its own missing sizes", () => {
    const out = withMissingGroupSizes(
      [cell("a", "6", "BLACK"), cell("b", "8", "BLACK"), cell("c", "7", "NAVY")],
      { fallbackProductId: "p1", groupOfProduct: () => "g", groupSizes: () => ["6", "7", "8"] },
    );
    const missing = out.filter(isMissingSizeBox).map((c) => `${c.color} ${c.size}`);
    expect(missing).toEqual(["BLACK 7", "NAVY 6", "NAVY 8"]);
  });

  it("changes nothing when every size exists", () => {
    const cells = [cell("a", "6"), cell("b", "7")];
    const out = withMissingGroupSizes(cells, { groupOfProduct: () => "g", groupSizes: () => ["6", "7"] });
    expect(out).toEqual(cells);
  });

  it("wholesale window never bills a missing box", () => {
    const variants = withMissingGroupSizes([cell("a", "6"), cell("c", "10")], {
      fallbackProductId: "p1",
      groupOfProduct: () => "g",
      groupSizes: () => ["6", "8", "10"],
    }) as any[];
    const { rows, colors } = buildMatrixLayout(variants);
    expect(rows.map((r) => r.size)).toEqual(["6", "8", "10"]);
    const qty: Record<string, string> = {};
    for (const r of rows) qty[`${r.key}::BLACK`] = "1";
    const items = buildSaleMatrixItems({ variants, rows, colors, qty, groupRates: {} });
    expect(items.map((i) => i.variant.size)).toEqual(["6", "10"]);
  });
});
