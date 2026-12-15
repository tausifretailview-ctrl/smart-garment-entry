import { describe, expect, it } from "vitest";
import { SALE_ORDER_STAGE_BADGE, saleOrderStage } from "./saleOrderStage";

describe("Sale Order dashboard status label", () => {
  it("accepted and not billed reads Confirmed; delivered reads Delivered", () => {
    expect(saleOrderStage({ status: "pending" })).toBe("pending");
    expect(saleOrderStage({ status: "pending", acceptance_status: "accepted", dispatch_status: "pending" })).toBe("confirmed");
    expect(saleOrderStage({ status: "pending", acceptance_status: "accepted", dispatch_status: "in_process" })).toBe("confirmed");
    expect(saleOrderStage({ status: "pending", acceptance_status: "accepted", dispatch_status: "delivered" })).toBe("delivered");
    // Accepted the old way (before SQL 75): the customer_accepted flag.
    expect(saleOrderStage({ status: "pending", customer_accepted: true })).toBe("confirmed");
    expect(SALE_ORDER_STAGE_BADGE.confirmed.label).toBe("Confirmed");
    expect(SALE_ORDER_STAGE_BADGE.delivered.label).toBe("Delivered");
  });

  it("billing keeps its labels; every item billed reads Completed", () => {
    expect(saleOrderStage({ status: "partial", acceptance_status: "accepted" })).toBe("partial");
    expect(saleOrderStage({ status: "confirmed", acceptance_status: "accepted" })).toBe("completed");
    expect(SALE_ORDER_STAGE_BADGE.completed.label).toBe("Completed");
    expect(saleOrderStage({ status: "invoiced", acceptance_status: "accepted" })).toBe("invoiced");
    expect(saleOrderStage({ status: "invoiced", acceptance_status: "accepted", dispatch_status: "delivered" })).toBe("delivered");
    expect(saleOrderStage({ status: "invoiced", acceptance_status: "accepted", dispatch_status: "in_process" })).toBe("dispatching");
    expect(SALE_ORDER_STAGE_BADGE.dispatching.label).toBe("Dispatched");
  });

  it("hold / reject read On Hold / Rejected; cancelled always Cancelled", () => {
    expect(saleOrderStage({ status: "pending", acceptance_status: "hold" })).toBe("on_hold");
    expect(saleOrderStage({ status: "pending", acceptance_status: "rejected" })).toBe("rejected");
    expect(saleOrderStage({ status: "cancelled", acceptance_status: "accepted", dispatch_status: "delivered" })).toBe("cancelled");
    // Dispatch is only for accepted orders: a stale delivered flag on a held order is not shown.
    expect(saleOrderStage({ status: "pending", acceptance_status: "hold", dispatch_status: "delivered" })).toBe("on_hold");
  });
});
