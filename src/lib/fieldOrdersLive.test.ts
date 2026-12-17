// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  FIELD_ORDERS_CHANGED_EVENT,
  fieldOrdersEventCovers,
  refreshFieldOrderScreens,
} from "./fieldOrdersLive";

describe("Field Sales live order status", () => {
  it("reloads the orders list, Home and the status alert, and tells the order screen", () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const seen: Event[] = [];
    const on = (e: Event) => seen.push(e);
    window.addEventListener(FIELD_ORDERS_CHANGED_EVENT, on);
    refreshFieldOrderScreens(qc, ["o1"]);
    window.removeEventListener(FIELD_ORDERS_CHANGED_EVENT, on);
    const heads = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0]);
    expect(heads).toEqual(["fs-my-orders", "fs-dashboard-orders", "fs-order-status-alerts"]);
    expect(seen).toHaveLength(1);
    expect(fieldOrdersEventCovers(seen[0], "o1")).toBe(true);
    expect(fieldOrdersEventCovers(seen[0], "o2")).toBe(false);
  });

  it("an event without order ids covers every order screen", () => {
    const e = new CustomEvent(FIELD_ORDERS_CHANGED_EVENT, { detail: { orderIds: null } });
    expect(fieldOrdersEventCovers(e, "any")).toBe(true);
    expect(fieldOrdersEventCovers(e, undefined)).toBe(false);
  });
});
