import { describe, expect, it } from "vitest";
import { groupBadgeCount, pendingBillsWithoutOrder } from "./menuAlertCounts";

describe("menu alert counts", () => {
  it("group badge sums only positive counts", () => {
    expect(groupBadgeCount(2, 0, false, null, undefined, 3)).toBe(5);
    expect(groupBadgeCount(false, 0)).toBe(0);
  });

  it("drops pending bills made for a sale order", () => {
    expect(pendingBillsWithoutOrder(["a", "b", "c"], [{ invoiced_sale_id: "b" }, { invoiced_sale_id: null }])).toEqual(["a", "c"]);
    expect(pendingBillsWithoutOrder([], [])).toEqual([]);
  });
});
