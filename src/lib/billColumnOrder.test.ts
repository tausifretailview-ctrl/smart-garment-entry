import { describe, expect, it } from "vitest";
import { applyBillColumnOrder, isBillColumnDragOn, isDefaultBillColumnOrder, moveBillColumn, parseBillColumnOrder } from "./billColumnOrder";
import { buildAllColumnKeys, buildEditableColumnKeys } from "@/hooks/useSalesInvoiceLineGridKeyboard";

const DEF = ["size", "qty", "mrp", "price", "gst", "total"] as const;

describe("bill column order", () => {
  it("no saved order: the app's own order", () => {
    expect(applyBillColumnOrder(DEF, null)).toEqual([...DEF]);
  });
  it("saved order wins; unknown keys dropped; new keys keep their default neighbour", () => {
    expect(applyBillColumnOrder(DEF, ["qty", "gst", "old_col", "price", "size", "total"])).toEqual(["qty", "mrp", "gst", "price", "size", "total"]);
    // Saved [total, qty]: size (before qty by default) is put first, mrp/price/gst after qty.
    expect(applyBillColumnOrder(DEF, ["total", "qty"])).toEqual(["size", "total", "qty", "mrp", "price", "gst"]);
  });
  it("drag right lands after the target, drag left before it", () => {
    expect(moveBillColumn([...DEF], "qty", "price")).toEqual(["size", "mrp", "price", "qty", "gst", "total"]);
    expect(moveBillColumn([...DEF], "gst", "qty")).toEqual(["size", "gst", "qty", "mrp", "price", "total"]);
    expect(moveBillColumn([...DEF], "qty", "qty")).toEqual([...DEF]);
  });
  it("default check, parse and the settings switch (off by default)", () => {
    expect(isDefaultBillColumnOrder(DEF, [...DEF])).toBe(true);
    expect(isDefaultBillColumnOrder(DEF, moveBillColumn([...DEF], "qty", "gst"))).toBe(false);
    expect(parseBillColumnOrder("not json")).toBeNull();
    expect(parseBillColumnOrder('["a",1,"b"]')).toEqual(["a", "b"]);
    expect(isBillColumnDragOn(undefined)).toBe(false);
    expect(isBillColumnDragOn({})).toBe(false);
    expect(isBillColumnDragOn({ column_drag_reorder: true })).toBe(true);
  });
});

describe("Sale Bill keyboard follows the dragged order", () => {
  const showCol = { stock: true, size: true, barcode: true, hsn: false, box: false, color: false, mrp: true, disc_percent: true, disc_amount: false, gst: true };
  it("default order unchanged without a saved order", () => {
    expect(buildEditableColumnKeys(showCol)).toEqual(["qty", "mrp", "price", "disc_percent"]);
  });
  it("Enter / Tab go left to right as the columns are on screen; Product stays first", () => {
    const order = ["stock", "size", "barcode", "price", "mrp", "qty", "gst", "disc_percent", "total"];
    expect(buildEditableColumnKeys(showCol, order)).toEqual(["price", "mrp", "qty", "disc_percent"]);
    expect(buildAllColumnKeys(showCol, order).slice(0, 2)).toEqual(["index", "product"]);
    expect(buildAllColumnKeys(showCol, order)).toEqual(["index", "product", "size", "barcode", "price", "mrp", "qty", "gst", "disc_percent", "total"]);
  });
});
