import { describe, expect, it } from "vitest";
import { orderForPrintPart, orderHasBilledAndPending, shortLines } from "./saleOrderPrintPart";

const order = {
  order_number: "SO/26-27/1",
  gross_amount: 1000,
  discount_amount: 0,
  flat_discount_amount: 0,
  gst_amount: 50,
  round_off: 0,
  net_amount: 1050,
  sale_order_items: [
    { id: "a", product_name: "COURT LEGACY", size: "10", order_qty: 6, fulfilled_qty: 4, pending_qty: 2, line_total: 600 },
    { id: "b", product_name: "DUNK LOW", size: "10", order_qty: 3, fulfilled_qty: 3, pending_qty: 0, line_total: 300 },
    { id: "c", product_name: "AIR MAX", size: "9", order_qty: 1, fulfilled_qty: 0, pending_qty: 1, line_total: 100 },
    { id: "d", product_name: "OLD", size: "8", order_qty: 5, fulfilled_qty: 0, pending_qty: 5, line_total: 500, deleted_at: "x" },
  ],
};

describe("orderForPrintPart", () => {
  it("full returns the order unchanged", () => {
    expect(orderForPrintPart(order, "full")).toBe(order);
  });

  it("pending keeps only short lines with their pending qty and scaled totals", () => {
    const p = orderForPrintPart(order, "pending");
    expect(p.sale_order_items!.map((l) => [l.id, l.order_qty, l.line_total])).toEqual([
      ["a", 2, 200],
      ["c", 1, 100],
    ]);
    expect(p.gross_amount).toBe(300);
    expect(p.gst_amount).toBe(15);
    expect(p.net_amount).toBe(315);
  });

  it("billed keeps only billed qty", () => {
    const b = orderForPrintPart(order, "billed");
    expect(b.sale_order_items!.map((l) => [l.id, l.order_qty, l.line_total])).toEqual([
      ["a", 4, 400],
      ["b", 3, 300],
    ]);
    expect(b.net_amount).toBe(735);
  });
});

describe("short lines", () => {
  it("lists live pending lines and knows when an order is part billed", () => {
    expect(shortLines(order.sale_order_items).map((l) => l.id)).toEqual(["a", "c"]);
    expect(orderHasBilledAndPending(order.sale_order_items)).toBe(true);
    expect(orderHasBilledAndPending([{ order_qty: 2, fulfilled_qty: 0, pending_qty: 2 }])).toBe(false);
  });
});
