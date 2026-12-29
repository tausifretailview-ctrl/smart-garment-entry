import { describe, expect, it } from "vitest";
import {
  FIELD_ORDER_STAGE,
  diffOrderStages,
  fieldInvoicePending,
  fieldOrderStage,
  orderAlertNotificationId,
  orderStatusAlertBody,
  orderStatusAlertTitle,
} from "./fieldOrderStatusAlerts";

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  order_number: `SO/${id}`,
  customer_name: "Ravi Traders",
  status: "pending",
  ...extra,
});

describe("Field Sales order status alerts", () => {
  it("reads the shop's Accept / Hold / Reject / Cancel as the salesman's words", () => {
    expect(FIELD_ORDER_STAGE[fieldOrderStage({ status: "pending", acceptance_status: "accepted" })].label).toBe("Pending in dispatch");
    expect(FIELD_ORDER_STAGE[fieldOrderStage({ status: "pending", acceptance_status: "hold" })].label).toBe("On hold");
    expect(FIELD_ORDER_STAGE[fieldOrderStage({ status: "pending", acceptance_status: "rejected" })].label).toBe("Rejected");
    expect(FIELD_ORDER_STAGE[fieldOrderStage({ status: "cancelled", acceptance_status: "accepted" })].label).toBe("Cancelled");
    expect(FIELD_ORDER_STAGE[fieldOrderStage({ status: "invoiced" })].label).toBe("Invoiced");
    expect(FIELD_ORDER_STAGE[fieldOrderStage({ status: "pending" })].label).toBe("Pending");
  });

  it("an accepted order follows Dispatch: pending in dispatch, packing done, dispatched", () => {
    const acc = { acceptance_status: "accepted" };
    expect(fieldOrderStage({ ...acc, status: "invoiced" })).toBe("confirmed");
    expect(fieldOrderStage({ ...acc, status: "pending", dispatch_details: { packed_at: "2026-12-29T10:00:00Z" } })).toBe("packed");
    expect(fieldOrderStage({ ...acc, status: "invoiced", dispatch_status: "in_process" })).toBe("dispatching");
    expect(fieldOrderStage({ ...acc, status: "invoiced", dispatch_status: "delivered" })).toBe("dispatching");
    expect(FIELD_ORDER_STAGE.packed.label).toBe("Packing done");
    expect(FIELD_ORDER_STAGE.dispatching.label).toBe("Dispatched");
    expect(fieldInvoicePending({ ...acc, status: "pending" })).toBe(true);
    expect(fieldInvoicePending({ ...acc, status: "partial" })).toBe(false);
    expect(fieldInvoicePending({ status: "pending" })).toBe(false);
    // A stage remembered before the change does not ring once.
    const r = row("5", { ...acc, status: "invoiced" });
    expect(diffOrderStages({ 5: "invoiced" }, [r]).changes).toEqual([]);
    expect(orderStatusAlertTitle({ row: r, from: "pending", to: "confirmed" })).toBe("✅ Order SO/5 accepted · pending in dispatch");
  });

  it("first look on a phone only remembers; later changes alert", () => {
    const first = diffOrderStages(null, [row("1"), row("2", { acceptance_status: "hold" })]);
    expect(first.changes).toEqual([]);
    expect(first.next).toEqual({ 1: "pending", 2: "on_hold" });

    const second = diffOrderStages(first.next, [
      row("1", { acceptance_status: "accepted" }),
      row("2", { acceptance_status: "hold" }),
      row("3"),
    ]);
    expect(second.changes.map((c) => [c.row.id, c.from, c.to])).toEqual([["1", "pending", "confirmed"]]);
    expect(second.next["3"]).toBe("pending");

    const third = diffOrderStages(second.next, [row("1", { status: "cancelled", acceptance_status: "accepted" })]);
    expect(third.changes[0].to).toBe("cancelled");
  });

  it("writes a short alert and a stable notification id", () => {
    const c = { row: row("9"), from: "pending" as const, to: "on_hold" as const };
    expect(orderStatusAlertTitle(c)).toBe("⏸️ Order SO/9 on hold");
    expect(orderStatusAlertBody(c)).toBe("Ravi Traders · was Pending, now On hold");
    const id = orderAlertNotificationId("9", "on_hold");
    expect(id).toBe(orderAlertNotificationId("9", "on_hold"));
    expect(id).not.toBe(orderAlertNotificationId("9", "confirmed"));
    expect(Number.isInteger(id) && id > 0 && id < 2 ** 31).toBe(true);
  });
});
