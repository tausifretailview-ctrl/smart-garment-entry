import { beforeEach, describe, expect, it } from "vitest";
import {
  addHeldOrder,
  heldOrderSummary,
  MAX_HELD_ORDERS,
  readHeldOrders,
  takeHeldOrder,
} from "./salesmanHeldOrders";

const item = (qty: number, total: number) => ({ id: `i${qty}`, quantity: qty, line_total: total });

describe("Field Sales held orders", () => {
  beforeEach(() => localStorage.clear());

  it("holds an order with products, newest first, per shop and login", () => {
    addHeldOrder("org1", "u1", { selectedCustomer: { id: "c1" }, orderItems: [item(2, 100)], notes: "" }, 1);
    addHeldOrder("org1", "u1", { selectedCustomer: { id: "c2" }, orderItems: [item(1, 50)], notes: "x" }, 2);
    const list = readHeldOrders<{ id: string }>("org1", "u1");
    expect(list.map((h) => h.selectedCustomer?.id)).toEqual(["c2", "c1"]);
    expect(readHeldOrders("org1", "u2")).toEqual([]);
    expect(readHeldOrders("org2", "u1")).toEqual([]);
  });

  it("does not hold an empty order", () => {
    expect(addHeldOrder("org1", "u1", { selectedCustomer: { id: "c1" }, orderItems: [], notes: "" })).toBeNull();
    expect(readHeldOrders("org1", "u1")).toEqual([]);
  });

  it("takes a held order off the list when started again", () => {
    const a = addHeldOrder("org1", "u1", { selectedCustomer: null, orderItems: [item(1, 10)], notes: "" }, 1)!;
    addHeldOrder("org1", "u1", { selectedCustomer: null, orderItems: [item(3, 30)], notes: "" }, 2);
    const taken = takeHeldOrder("org1", "u1", a.id);
    expect(taken?.id).toBe(a.id);
    expect(readHeldOrders("org1", "u1")).toHaveLength(1);
    expect(takeHeldOrder("org1", "u1", a.id)).toBeNull();
  });

  it("keeps at most the newest MAX_HELD_ORDERS", () => {
    for (let i = 0; i < MAX_HELD_ORDERS + 3; i++) {
      addHeldOrder("org1", "u1", { selectedCustomer: null, orderItems: [item(1, i)], notes: "" }, i);
    }
    const list = readHeldOrders("org1", "u1");
    expect(list).toHaveLength(MAX_HELD_ORDERS);
    expect(list[0].heldAt).toBe(MAX_HELD_ORDERS + 2);
  });

  it("reads broken storage as no held orders", () => {
    localStorage.setItem("fs-held-orders:org1:u1", "{oops");
    expect(readHeldOrders("org1", "u1")).toEqual([]);
  });

  it("sums pieces and amount", () => {
    expect(heldOrderSummary({ orderItems: [item(2, 907.45), item(1, 877.1)] })).toEqual({ pieces: 3, amount: 1784.55 });
  });
});
