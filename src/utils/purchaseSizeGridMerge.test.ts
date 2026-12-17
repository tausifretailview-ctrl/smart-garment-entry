import { describe, expect, it } from "vitest";
import { mergeRepeatedGridSizes } from "./purchaseSizeGridMerge";

describe("purchase size grid: a size there more than once", () => {
  it("shows the newest rate, barcode and id, with the stock of both (Dec 2026: 520 loaded, 580 wanted)", () => {
    const merged = mergeRepeatedGridSizes([
      { id: "old", size: "None", pur_price: 390, sale_price: 520, barcode: "420001", stock_qty: 2, created_at: "2026-08-01T10:00:00Z" },
      { id: "new", size: "None ", pur_price: 435, sale_price: 580, barcode: "420002", stock_qty: 3, created_at: "2026-11-20T10:00:00Z" },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ id: "new", size: "None", pur_price: 435, sale_price: 580, barcode: "420002", stock_qty: 5 });
  });

  it("the newest first in the list stays; a later purchase of the older row makes it the newest", () => {
    const first = mergeRepeatedGridSizes([
      { id: "new", size: "M", sale_price: 580, created_at: "2026-11-20" },
      { id: "old", size: "M", sale_price: 520, created_at: "2026-08-01" },
    ]);
    expect(first[0].id).toBe("new");
    const bought = mergeRepeatedGridSizes([
      { id: "new", size: "M", sale_price: 580, created_at: "2026-11-20" },
      { id: "old", size: "M", sale_price: 520, created_at: "2026-08-01", last_purchase_date: "2026-12-01" },
    ]);
    expect(bought[0].id).toBe("old");
  });

  it("no dates: the first row stays, as before; other sizes untouched and sorted", () => {
    const merged = mergeRepeatedGridSizes([
      { id: "a", size: "L", sale_price: 520 },
      { id: "b", size: "L", sale_price: 580 },
      { id: "c", size: "S", sale_price: 500 },
    ]);
    expect(merged.map((m) => m.id)).toEqual(["c", "a"]);
  });
});

describe("size groups (Dec 2026: kids 2-5 and 1-13 of one article)", () => {
  it("keeps size 2 of two size groups as two boxes", async () => {
    const { mergeRepeatedGridSizes } = await import("./purchaseSizeGridMerge");
    const merged = mergeRepeatedGridSizes([
      { id: "a", size: "2", color: "BLACK", size_group: "KIDS 2-5" },
      { id: "b", size: "2", color: "BLACK", size_group: "KIDS 1-13" },
    ]);
    expect(merged.map((m) => m.id).sort()).toEqual(["a", "b"]);
  });
});
