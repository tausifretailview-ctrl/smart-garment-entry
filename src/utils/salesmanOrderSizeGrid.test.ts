import { describe, expect, it } from "vitest";
import {
  salesmanSizeBoxCount,
  sizeRangeLabel,
  sizeSheetPrefill,
  sizeSheetSections,
  variantsForSalesmanSizeGrid,
} from "./salesmanOrderSizeGrid";
import { sizeLotQtyKey } from "./mergeSizeColorVariantsForGrid";

describe("salesman order size grid", () => {
  it("shows one box per size when the same size has several stock rows", () => {
    const rows = [
      { id: "a", product_id: "p", size: "4", color: "BK", stock_qty: 8, sale_price: 500 },
      { id: "b", product_id: "p", size: "4", color: "BK", stock_qty: 3, sale_price: 500 },
      { id: "c", product_id: "p", size: "4", color: "BK", stock_qty: 1, sale_price: 500 },
      { id: "d", product_id: "p", size: "5", color: "BK", stock_qty: 2, sale_price: 500 },
      { id: "e", product_id: "p", size: "3", color: "BK", stock_qty: 8, sale_price: 500 },
    ];

    const grid = variantsForSalesmanSizeGrid(rows);

    expect(salesmanSizeBoxCount(rows)).toBe(3);
    expect(grid).toHaveLength(3);
    expect(grid.find((cell) => cell.size === "4")).toMatchObject({
      color: "BK",
      stock_qty: 12,
      variant_ids: ["a", "b", "c"],
    });
    expect(grid.find((cell) => cell.size === "5")?.stock_qty).toBe(2);
  });

  it("keeps two colours of the same size as separate boxes", () => {
    const rows = [
      { id: "bk", product_id: "p", size: "4", color: "BK", stock_qty: 4, sale_price: 500 },
      { id: "rd", product_id: "p", size: "4", color: "RD", stock_qty: 1, sale_price: 500 },
    ];
    const grid = variantsForSalesmanSizeGrid(rows);
    expect(grid).toHaveLength(2);
    expect(grid.map((cell) => cell.color).sort()).toEqual(["BK", "RD"]);
  });

  it("keeps out-of-stock sizes so they can still be booked", () => {
    const rows = [
      { id: "s3", product_id: "p", size: "3", color: "BK", stock_qty: 0, sale_price: 500 },
      { id: "s4", product_id: "p", size: "4", color: "BK", stock_qty: 5, sale_price: 500 },
    ];
    const grid = variantsForSalesmanSizeGrid(rows);
    expect(grid).toHaveLength(2);
    expect(grid.find((cell) => cell.size === "3")?.stock_qty).toBe(0);
  });

  it("a size in two price lots is two boxes, each at its own price (KD-7)", () => {
    // RED kids lot ₹123.50 (sizes 5–11) and boys lot ₹143 (sizes 11–13, 1, 4, 5): 5 and 11 are in both.
    const rows = [
      { id: "k5", product_id: "kids", size: "5", color: "RED", stock_qty: 6, sale_price: 123.5, mrp: 190 },
      { id: "k11", product_id: "kids", size: "11", color: "RED", stock_qty: 4, sale_price: 123.5, mrp: 190 },
      { id: "b5", product_id: "boys", size: "5", color: "RED", stock_qty: 9, sale_price: 143, mrp: 220 },
      { id: "b11", product_id: "boys", size: "11", color: "RED", stock_qty: 2, sale_price: 143, mrp: 220 },
      { id: "b1", product_id: "boys", size: "1", color: "RED", stock_qty: 7, sale_price: 143, mrp: 220 },
    ];
    const grid = variantsForSalesmanSizeGrid(rows, {
      products: [
        { id: "kids", product_name: "KD-7", size_group_id: "g-kids" },
        { id: "boys", product_name: "KD-7", size_group_id: "g-boys" },
      ],
    });
    expect(grid).toHaveLength(5);
    const five = grid.filter((c) => c.size === "5");
    expect(five.map((c) => [c.id, c.sale_price, c.stock_qty, c.size_group_id])).toEqual(
      expect.arrayContaining([
        ["k5", 123.5, 6, "g-kids"],
        ["b5", 143, 9, "g-boys"],
      ]),
    );

    const sections = sizeSheetSections(grid);
    expect(sections.map((s) => [s.price, s.mrp, s.sizeGroupId, s.cells.length])).toEqual([
      [123.5, 190, "g-kids", 2],
      [143, 220, "g-boys", 3],
    ]);
  });

  it("same price, two size groups: a section per size group, smaller sizes first", () => {
    const cells = [
      { id: "8", size: "8", sale_price: 1350, mrp: 1500, size_group_id: "g711" },
      { id: "2", size: "2", sale_price: 1350, mrp: 1500, size_group_id: "g16" },
      { id: "7", size: "7", sale_price: 1350, mrp: 1500, size_group_id: "g711" },
    ];
    expect(sizeSheetSections(cells).map((s) => [s.sizeGroupId, s.cells.map((c) => c.id)])).toEqual([
      ["g16", ["2"]],
      ["g711", ["8", "7"]],
    ]);
  });

  it("same group and price, two MRPs: a section per MRP", () => {
    const cells = [
      { id: "a", size: "6", sale_price: 500, mrp: 700, size_group_id: "g" },
      { id: "b", size: "6", sale_price: 500, mrp: 799, size_group_id: "g" },
    ];
    expect(sizeSheetSections(cells).map((s) => s.mrp)).toEqual([700, 799]);
  });

  it("one price: one section, as before", () => {
    const rows = [
      { id: "a", product_id: "p", size: "6", color: "BK", stock_qty: 1, sale_price: 500 },
      { id: "b", product_id: "p", size: "7", color: "BK", stock_qty: 1, sale_price: 500 },
    ];
    expect(sizeSheetSections(variantsForSalesmanSizeGrid(rows))).toHaveLength(1);
  });

  it("section label from the sizes when the lot has no size group", () => {
    expect(sizeRangeLabel(["5", "6", "11"])).toBe("Sizes 5–11");
    expect(sizeRangeLabel(["2"])).toBe("Size 2");
    expect(sizeRangeLabel([])).toBe("");
  });

  it("editing: each price lot's quantity goes back to its own box", () => {
    const cells = [
      { id: "k5", size: "5", color: "RED", sale_price: 123.5 },
      { id: "b5", size: "5", color: "RED", sale_price: 143 },
    ];
    const qty = { [sizeLotQtyKey("5", "RED", 123.5)]: 2, [sizeLotQtyKey("5", "RED", 143)]: 3 };
    const steps = sizeSheetPrefill(cells, qty, new Map());
    expect(steps).toEqual([
      { kind: "fill", key: sizeLotQtyKey("5", "RED", 123.5), color: "RED", id: "k5", qty: 2 },
      { kind: "fill", key: sizeLotQtyKey("5", "RED", 143), color: "RED", id: "b5", qty: 3 },
    ]);
  });

  it("editing: the full grid shows the box under another stock row: the quantity moves there", () => {
    const key = sizeLotQtyKey("5", "RED", 143);
    const placed = new Map([[key, { color: "RED", id: "old-row" }]]);
    const steps = sizeSheetPrefill([{ id: "b5", size: "5", color: "RED", sale_price: 143 }], { [key]: 3 }, placed);
    expect(steps).toEqual([{ kind: "move", key, color: "RED", id: "b5", fromColor: "RED", fromId: "old-row" }]);
    // Already in the right box: nothing to do.
    expect(sizeSheetPrefill([{ id: "b5", size: "5", color: "RED", sale_price: 143 }], { [key]: 3 }, new Map([[key, { color: "RED", id: "b5" }]]))).toEqual([]);
  });

  it("editing: a price no box has any more goes to the same size and colour", () => {
    const steps = sizeSheetPrefill([{ id: "b5", size: "5", color: "RED", sale_price: 150 }], { [sizeLotQtyKey("5", "RED", 143)]: 3 }, new Map());
    expect(steps).toEqual([{ kind: "fill", key: sizeLotQtyKey("5", "RED", 143), color: "RED", id: "b5", qty: 3 }]);
  });
});
