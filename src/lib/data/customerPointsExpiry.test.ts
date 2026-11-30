import { describe, expect, it, vi } from "vitest";
import { expireCustomerPoints, pointsExpiryConfigured, pointsExpiryMonths, pointsExpirySettings } from "./customerPointsExpiry";
import { pointsForBillAmount } from "@/utils/whatsappInvoiceCaption";

/** Patel R Choice: ₹3,000–3,999 → 300, ₹4,000–4,999 → 400 … up to ₹1,00,000 (10,000 points). */
const patel = {
  enable_points_system: true,
  points_ratio_amount: 1000,
  points_per_ratio: 100,
  points_rounding: "slab",
  min_purchase_for_points: 3000,
  max_points_per_bill: 10000,
};

describe("Patel R Choice slabs", () => {
  it("earns 100 points per full ₹1,000 from ₹3,000, at most 10,000", () => {
    const at = (n: number) => pointsForBillAmount(n, patel);
    expect([at(2999), at(3000), at(3999), at(4000), at(4999), at(5000)]).toEqual([0, 300, 300, 400, 400, 500]);
    expect([at(99999), at(100000), at(150000)]).toEqual([9900, 10000, 10000]);
  });
  it("₹999 prices count: ₹3,500–3,998 → 300, ₹3,999 → 400 (the next step from ₹1 short)", () => {
    const at = (n: number) => pointsForBillAmount(n, { ...patel, points_rounding: "slab_999" });
    expect([at(3000), at(3500), at(3998), at(3998.99), at(3999), at(4000), at(4998), at(4999)]).toEqual([
      300, 300, 300, 300, 400, 400, 400, 500,
    ]);
    // The minimum bill stays as set: ₹2,999 earns nothing at a ₹3,000 minimum, 300 at ₹2,999.
    expect(at(2999)).toBe(0);
    expect(pointsForBillAmount(2999, { ...patel, points_rounding: "slab_999", min_purchase_for_points: 2999 })).toBe(300);
    expect([at(99998), at(99999), at(150000)]).toEqual([9900, 10000, 10000]);
  });
  it("round down (not slabs) gives ₹3,999 → 399, as before", () => {
    expect(pointsForBillAmount(3999, { ...patel, points_rounding: "floor" })).toBe(399);
  });
  it("no limit when the maximum is 0 (other shops unchanged)", () => {
    expect(pointsForBillAmount(150000, { ...patel, max_points_per_bill: 0 })).toBe(15000);
    expect(pointsForBillAmount(2500, { enable_points_system: true })).toBe(25);
  });
});

describe("points expiry", () => {
  it("is on only with points and a period", () => {
    expect(pointsExpiryConfigured({ enable_points_system: true, points_expiry_months: 6 })).toBe(true);
    expect(pointsExpiryConfigured({ enable_points_system: true, points_expiry_days: 180 })).toBe(true);
    expect(pointsExpiryConfigured({ enable_points_system: false, points_expiry_months: 6 })).toBe(false);
    expect(pointsExpiryConfigured({ enable_points_system: true })).toBe(false);
  });
  it("months are saved with days for the customer app", () => {
    expect(pointsExpirySettings(6)).toEqual({ points_expiry_months: 6, points_expiry_days: 180 });
    expect(pointsExpirySettings(-2)).toEqual({ points_expiry_months: 0, points_expiry_days: 0 });
    expect(pointsExpiryMonths({ points_expiry_days: 180 })).toBe(6);
    expect(pointsExpiryMonths({ points_expiry_months: 6, points_expiry_days: 1 })).toBe(6);
  });
  it("calls the database step for one customer or the whole shop; missing SQL is reported, not thrown", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { customers: 2, points: 500 }, error: null });
    expect(await expireCustomerPoints({ rpc }, "org", "c1")).toEqual({ customers: 2, points: 500, missingSql: false });
    expect(rpc).toHaveBeenCalledWith("expire_customer_points", { p_organization_id: "org", p_customer_id: "c1" });
    await expireCustomerPoints({ rpc }, "org");
    expect(rpc).toHaveBeenLastCalledWith("expire_customer_points", { p_organization_id: "org" });
    const missing = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202", message: "" } }) };
    expect(await expireCustomerPoints(missing, "org")).toEqual({ customers: 0, points: 0, missingSql: true });
  });
});
