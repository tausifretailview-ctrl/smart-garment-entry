import { describe, expect, it } from "vitest";
import { fieldDispatchInfo, hasFieldDispatchInfo } from "./fieldOrderDispatch";

describe("fieldDispatchInfo", () => {
  it("bill counts win, the order fills gaps; packed before dispatch", () => {
    const i = fieldDispatchInfo(
      { dispatch_status: "pending", dispatch_details: { packed_at: "2026-12-17T10:00:00Z", transporter_name: "VRL", rolls: 9 } },
      { sale_number: "INV/1927", b2b_details: { cartons: 3, rolls: 2 } },
    );
    expect(i).toMatchObject({ step: "packed", cartons: 3, bundles: 2, transport: "VRL", billNo: "INV/1927" });
    expect(hasFieldDispatchInfo(i)).toBe(true);
  });

  it("dispatched and delivered steps, staff name", () => {
    expect(fieldDispatchInfo({ dispatch_status: "in_process", dispatch_staff: "RAMESH" }, null)).toMatchObject({
      step: "dispatched",
      dispatchedBy: "RAMESH",
    });
    expect(fieldDispatchInfo({ dispatch_status: "delivered" }, null).step).toBe("delivered");
  });

  it("nothing yet: hidden", () => {
    expect(hasFieldDispatchInfo(fieldDispatchInfo({ dispatch_status: "pending" }, null))).toBe(false);
  });
});
