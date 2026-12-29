import { describe, expect, it } from "vitest";
import { buildSaleOrderTimeline, notesNameOrder } from "./saleOrderHistory";

const order = { id: "o1", order_number: "SO/26-27/3", created_at: "2026-12-17T05:00:00Z", net_amount: 1000, salesman: "Ravi" };

describe("buildSaleOrderTimeline", () => {
  it("shows created, one joined edit, acceptance and bills in time order", () => {
    const t = buildSaleOrderTimeline({
      order,
      audit: [
        { id: "a1", action: "SALE_ORDER_CREATED", created_at: "2026-12-17T05:00:00Z", user_email: "a@x.com", new_values: { net_amount: 1000 } },
        { id: "a2", action: "SALE_ORDER_UPDATED", created_at: "2026-12-17T07:00:00Z", user_email: "b@x.com",
          old_values: { net_amount: 1000, customer_name: "A" }, new_values: { net_amount: 1200, customer_name: "A" } },
        { id: "a3", action: "SALE_ORDER_ITEMS_EDITED", created_at: "2026-12-17T07:00:02Z", user_email: "b@x.com",
          new_values: { item_changes: ["Added: SHIRT (M) x 2 @ ₹100"] } },
        { id: "a4", action: "SALE_ORDER_ACCEPTANCE", created_at: "2026-12-17T08:00:00Z", user_email: "a@x.com",
          old_values: { acceptance_status: null }, new_values: { acceptance_status: "hold" } },
      ],
      bills: [{ id: "s1", sale_number: "INV/26-27/3", net_amount: 1200, created_at: "2026-12-17T09:00:00Z" }],
    });
    expect(t.map((e) => e.title)).toEqual(["Order Created", "Order Edited", "Order Put on Hold", "Sale Bill INV/26-27/3"]);
    expect(t[0].lines[0]).toBe("By: a@x.com");
    expect(t[1].lines).toEqual(["By: b@x.com", "amount: ₹1,000.00 → ₹1,200.00", "Added: SHIRT (M) x 2 @ ₹100"]);
  });

  it("skips header noise right after create and falls back to dispatch times", () => {
    const t = buildSaleOrderTimeline({
      order: { ...order, dispatch_started_at: "2026-12-17T10:00:00Z", delivered_at: "2026-12-18T10:00:00Z" },
      audit: [
        { id: "a1", action: "SALE_ORDER_CREATED", created_at: "2026-12-17T05:00:00Z", user_email: "a@x.com" },
        { id: "a2", action: "SALE_ORDER_UPDATED", created_at: "2026-12-17T05:00:20Z", user_email: "a@x.com",
          old_values: { net_amount: 0 }, new_values: { net_amount: 1000 } },
      ],
      bills: [],
    });
    expect(t.map((e) => e.title)).toEqual(["Order Created", "Dispatch Started", "Delivered"]);
  });
});

describe("notesNameOrder", () => {
  it("matches the exact order number only", () => {
    expect(notesNameOrder("Converted from Sale Order SO/26-27/3", "SO/26-27/3")).toBe(true);
    expect(notesNameOrder("Converted from Sale Orders SO/26-27/3, SO/26-27/4", "SO/26-27/3")).toBe(true);
    expect(notesNameOrder("Converted from Sale Order SO/26-27/30", "SO/26-27/3")).toBe(false);
  });
  it("a plain number counts only in the converted-from list", () => {
    expect(notesNameOrder("Converted from Sale Order 1", "1")).toBe(true);
    expect(notesNameOrder("Converted from Sale Orders 3, 1", "1")).toBe(true);
    expect(notesNameOrder("Converted from Sale Order 11", "1")).toBe(false);
    expect(notesNameOrder("Converted from Sale Order ORD-1", "1")).toBe(false);
    expect(notesNameOrder("Send 1 box extra", "1")).toBe(false);
  });
});
