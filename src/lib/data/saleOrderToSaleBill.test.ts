import { describe, expect, it } from "vitest";
import { allocateBillToOrderLines } from "./saleOrderToSaleBill";

const line = (id: string, order_id: string, variant_id: string, pending_qty: number, extra: Record<string, unknown> = {}) => ({
  id,
  order_id,
  variant_id,
  product_id: "p1",
  barcode: `B${variant_id}`,
  size: "8",
  color: "BK",
  pending_qty,
  ...extra,
});

describe("allocateBillToOrderLines", () => {
  it("takes the billed qty up to each line's pending qty", () => {
    expect(
      allocateBillToOrderLines([line("a", "so1", "v1", 3), line("b", "so1", "v2", 2)], [
        { variantId: "v1", quantity: 3 },
        { variantId: "v2", quantity: 1 },
      ]),
    ).toEqual([
      { id: "a", convert_qty: 3 },
      { id: "b", convert_qty: 1 },
    ]);
  });

  it("removed items stay pending; extra pieces and new items stay on the bill only", () => {
    expect(
      allocateBillToOrderLines([line("a", "so1", "v1", 2), line("b", "so1", "v2", 2)], [
        { variantId: "v1", quantity: 5 },
        { variantId: "v9", quantity: 4 },
      ]),
    ).toEqual([{ id: "a", convert_qty: 2 }]);
  });

  it("adds up two bill lines of one item and gives the older order its qty first", () => {
    expect(
      allocateBillToOrderLines([line("old", "so1", "v1", 2), line("new", "so2", "v1", 3)], [
        { variantId: "v1", quantity: 2 },
        { variantId: "v1", quantity: 1 },
      ]),
    ).toEqual([
      { id: "old", convert_qty: 2 },
      { id: "new", convert_qty: 1 },
    ]);
  });

  it("matches by barcode, then product + size + colour, when the line has no variant", () => {
    expect(
      allocateBillToOrderLines([line("a", "so1", "", 2, { variant_id: null, barcode: "200001" })], [
        { variantId: "v7", barcode: "200001", quantity: 1 },
      ]),
    ).toEqual([{ id: "a", convert_qty: 1 }]);
    expect(
      allocateBillToOrderLines([line("a", "so1", "", 2, { variant_id: null, barcode: null })], [
        { variantId: "v7", productId: "p1", size: "8", color: "bk", quantity: 2 },
      ]),
    ).toEqual([{ id: "a", convert_qty: 2 }]);
  });
});
