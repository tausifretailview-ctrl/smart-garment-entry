import { describe, expect, it } from "vitest";
import {
  gateOwnShopProof,
  isOwnShopProofRequired,
  mobileLast10,
  ownShopProofMessage,
  ownShopProofScope,
} from "./saleReturnOwnShopProof";

describe("company barcode returns need this shop's bill", () => {
  it("is off unless switched on", () => {
    expect(isOwnShopProofRequired(null)).toBe(false);
    expect(isOwnShopProofRequired({})).toBe(false);
    expect(isOwnShopProofRequired({ sale_return_universal_needs_own_bill: true })).toBe(true);
  });

  it("picks bill first, then a real customer, then a mobile", () => {
    expect(ownShopProofScope({ saleId: "s1", customerId: "c1" })).toEqual({ kind: "bill", saleId: "s1" });
    expect(ownShopProofScope({ customerId: "c1", customerName: "Ravi" })).toEqual({ kind: "customer", customerId: "c1" });
    expect(ownShopProofScope({ customerId: "c1" })).toEqual({ kind: "customer", customerId: "c1" });
    expect(ownShopProofScope({ customerId: "w", customerName: "Walk-in Customer", customerPhone: "+91 98765 43210" })).toEqual({
      kind: "mobile",
      last10: "9876543210",
    });
    expect(ownShopProofScope({ customerId: "w", customerName: "Cash" })).toEqual({ kind: "none" });
    expect(ownShopProofScope({ customerPhone: "12345" })).toEqual({ kind: "none" });
  });

  it("mobileLast10 needs 10 digits", () => {
    expect(mobileLast10("98765-43210")).toBe("9876543210");
    expect(mobileLast10("98765")).toBeNull();
  });

  it("blocks with no proof, not sold to the party, or over the limit", () => {
    expect(gateOwnShopProof({ kind: "none" }, 5, 5, 1)).toMatchObject({ ok: false, reason: "no-proof" });
    expect(gateOwnShopProof({ kind: "customer", customerId: "c" }, 0, 0, 1)).toMatchObject({ ok: false, reason: "not-sold-to-party" });
    expect(gateOwnShopProof({ kind: "bill", saleId: "s" }, 2, 1, 2)).toMatchObject({ ok: false, reason: "over-limit", maxReturnable: 1 });
    expect(gateOwnShopProof({ kind: "bill", saleId: "s" }, 2, 2, 2)).toEqual({ ok: true });
  });

  it("tells the cashier what to do", () => {
    const m = ownShopProofMessage({ ok: false, reason: "no-proof", maxReturnable: 0 }, { kind: "none" });
    expect(m.description).toContain("Bill No");
    const n = ownShopProofMessage({ ok: false, reason: "not-sold-to-party", maxReturnable: 0 }, { kind: "mobile", last10: "1" });
    expect(n.description).toContain("to this mobile number");
  });
});
