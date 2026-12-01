import { describe, expect, it } from "vitest";
import { billDiscountForPoints, discountStopsPoints, pointsForBillAmount } from "./whatsappInvoiceCaption";
import { billEarnAfterReturns } from "@/lib/data/billPointsAfterReturn";

// ₹1,000 = 100 points, whole steps.
const rule = { enable_points_system: true, points_ratio_amount: 1000, points_per_ratio: 100, points_rounding: "slab" };
const full = { mrp: 1000, unitCost: 1000, quantity: 2, netAmount: 2000 };

describe("points: no points on a bill with a discount", () => {
  it("reads the bill's discounts from cart lines", () => {
    expect(billDiscountForPoints([full], 0)).toEqual({ given: 0, belowMrp: 0 });
    // 10% on the line.
    expect(billDiscountForPoints([{ ...full, netAmount: 1800 }], 0)).toEqual({ given: 200, belowMrp: 0 });
    // Bill (flat) discount.
    expect(billDiscountForPoints([full], 150)).toEqual({ given: 150, belowMrp: 0 });
    // Sale price ₹900 on an MRP of ₹1,000, nothing typed at billing.
    expect(billDiscountForPoints([{ mrp: 1000, unitCost: 900, quantity: 2, netAmount: 1800 }], 0)).toEqual({ given: 0, belowMrp: 200 });
    // Price below MRP and ₹50 off on top.
    expect(billDiscountForPoints([{ mrp: 1000, unitCost: 900, quantity: 1, netAmount: 850 }], 0)).toEqual({ given: 50, belowMrp: 100 });
  });

  it("reads the same from saved sale_items rows", () => {
    expect(billDiscountForPoints([{ mrp: 1000, unit_price: 900, quantity: 1, line_total: 850 }], 25)).toEqual({ given: 75, belowMrp: 100 });
    expect(billDiscountForPoints(null, null)).toEqual({ given: 0, belowMrp: 0 });
  });

  it("option off: a discounted bill earns as before", () => {
    const disc = billDiscountForPoints([{ ...full, netAmount: 1800 }], 0);
    expect(pointsForBillAmount(1800, rule, disc)).toBe(100);
    expect(discountStopsPoints(rule, disc)).toBe(false);
  });

  it("option on: Disc % / Disc ₹ / bill discount stop the points, a full-price bill earns", () => {
    const on = { ...rule, no_points_on_discount: true };
    expect(pointsForBillAmount(2000, on, billDiscountForPoints([full], 0))).toBe(200);
    expect(pointsForBillAmount(1800, on, billDiscountForPoints([{ ...full, netAmount: 1800 }], 0))).toBe(0);
    expect(pointsForBillAmount(1850, on, billDiscountForPoints([full], 150))).toBe(0);
    // No discount figures given (old callers): the option is not applied.
    expect(pointsForBillAmount(1800, on)).toBe(100);
  });

  it("a sale price below MRP stops the points only with the second option", () => {
    const below = billDiscountForPoints([{ mrp: 1000, unitCost: 900, quantity: 2, netAmount: 1800 }], 0);
    expect(pointsForBillAmount(1800, { ...rule, no_points_on_discount: true }, below)).toBe(100);
    expect(pointsForBillAmount(1800, { ...rule, no_points_on_discount: true, no_points_below_mrp: true }, below)).toBe(0);
    // The second option alone does nothing.
    expect(pointsForBillAmount(1800, { ...rule, no_points_below_mrp: true }, below)).toBe(100);
  });

  it("paise from a rounded scheme price are not a discount", () => {
    // 3 for ₹500: ₹166.67 each, line ₹500.
    const scheme = billDiscountForPoints([{ mrp: 166.67, unitCost: 166.67, quantity: 3, netAmount: 500 }], 0);
    expect(scheme.given).toBeLessThan(0.5);
    expect(pointsForBillAmount(5000, { ...rule, no_points_on_discount: true }, scheme)).toBe(500);
  });
});

describe("points: a shop that gives no points", () => {
  it("earns nothing, with or without a discount", () => {
    const shop = { ...rule, shop_earns_no_points: true };
    expect(pointsForBillAmount(5000, shop)).toBe(0);
    expect(pointsForBillAmount(5000, shop, billDiscountForPoints([full], 0))).toBe(0);
    expect(pointsForBillAmount(5000, { ...rule, shop_earns_no_points: false })).toBe(500);
  });

  it("a bill that earned before keeps earning on what was kept after a return", () => {
    const bill = { net_amount: 4000, payment_method: "cash", points_redeemed_amount: 0 };
    expect(billEarnAfterReturns(bill, 1000, { ...rule, shop_earns_no_points: true })).toBe(300);
  });
});
