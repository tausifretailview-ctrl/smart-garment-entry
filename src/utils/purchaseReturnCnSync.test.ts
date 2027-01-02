import { describe, expect, it } from "vitest";
import { planReturnCnSync } from "./purchaseReturnCnSync";

describe("planReturnCnSync", () => {
  const open = { credit_status: "adjusted_outstanding", credit_note_id: "cn", linked_bill_id: null };
  it("updates a CN not on a bill when the return amount changed (ZEALOUS 2,172 → 19,491.15)", () => {
    expect(planReturnCnSync(open, 2172, 19491.15)).toBe("update");
    expect(planReturnCnSync({ ...open, credit_status: "pending" }, 2172, 19491.15)).toBe("update");
    expect(planReturnCnSync({ ...open, credit_status: null }, 100, 90)).toBe("update");
  });
  it("leaves it when the amount is the same or there is no CN", () => {
    expect(planReturnCnSync(open, 19491.15, 19491.15)).toBe("none");
    expect(planReturnCnSync({ ...open, credit_note_id: null }, 2172, 19491.15)).toBe("none");
    expect(planReturnCnSync(open, null, 19491.15)).toBe("none");
  });
  it("only warns for a CN already on a bill or refunded", () => {
    expect(planReturnCnSync({ ...open, credit_status: "adjusted", linked_bill_id: "b" }, 2172, 19491.15)).toBe("warn");
    expect(planReturnCnSync({ ...open, credit_status: "refunded" }, 2172, 19491.15)).toBe("warn");
  });
});
