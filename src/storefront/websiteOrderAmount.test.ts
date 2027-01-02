import { describe, expect, it } from "vitest";
import {
  checkOnlinePayAmount,
  claimedAmountsFromOrder,
  maxPointsAmount,
  parseStoreDiscount,
  storeDiscountedPrice,
  type ServerPerks,
} from "../../supabase/functions/_shared/websiteOrderAmount";
import { buildEllaOrderMessage } from "./ellaOrder";
import { ellaOrderSavings } from "./ellaPerks";
import type { EllaCartLine } from "./ellaCart";

const customer = { customerName: "Asha", customerPhone: "9876543210", address: "12 MG Road, Pune", pincode: "411001" };

function line(price: number, qty: number, code = "ZQ-AK45"): EllaCartLine {
  return {
    key: code,
    productId: "p",
    variantId: null,
    code,
    name: code,
    size: "M",
    price,
    priceLabel: `₹${price}`,
    qty,
    maxQty: null,
  };
}

describe("website online pay amount check", () => {
  it("accepts an honest full payment built by the website", () => {
    const cart = [line(3200, 1)];
    const message = buildEllaOrderMessage({ cart, total: 3200, method: "upi", customer, payOnline: true });
    const check = checkOnlinePayAmount({ message, lines: [{ qty: 1, unitPrice: 3200 }], offer: null, perks: null });
    expect(check).toEqual({ ok: true, amount: 3200, expectedTotal: 3200 });
  });

  it("refuses ₹1 typed in for a ₹3,200 order", () => {
    const message = "STORE ORDER · ZQ-AK45 M x1 @₹3,200 · Total ₹1 · Pay ₹1 online · Ship: x · PIN 411001";
    const check = checkOnlinePayAmount({ message, lines: [{ qty: 1, unitPrice: 3200 }], offer: null, perks: null });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toBe("total_below_prices");
  });

  it("refuses a real total with a small online amount and no due-later part", () => {
    const message = "STORE ORDER · ZQ-AK45 M x1 · Total ₹3,200 · Pay ₹100 online";
    const check = checkOnlinePayAmount({ message, lines: [{ qty: 1, unitPrice: 3200 }], offer: null, perks: null });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toBe("pay_below_total");
  });

  it("accepts the 30% advance and refuses a smaller advance", () => {
    const cart = [line(3200, 1)];
    const message = buildEllaOrderMessage({ cart, total: 3200, method: "advance", customer, payOnline: true });
    expect(checkOnlinePayAmount({ message, lines: [{ qty: 1, unitPrice: 3200 }], offer: null, perks: null })).toMatchObject({
      ok: true,
      amount: 960,
    });
    const cheat = "STORE ORDER · x · Total ₹3,200 · Pay ₹100 online · Due later ₹3,100";
    const check = checkOnlinePayAmount({ message: cheat, lines: [{ qty: 1, unitPrice: 3200 }], offer: null, perks: null });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toBe("advance_too_small");
  });

  it("allows a real offer code and reward points, not a made-up discount", () => {
    const perks: ServerPerks = {
      pointsEnabled: true,
      redemptionEnabled: true,
      points: 500,
      pointValue: 1,
      minPoints: 1,
      maxRedeemPercent: 10,
      minPurchaseForRedemption: 0,
    };
    const offer = { discountPercent: 10, discountFlat: null, minOrder: null };
    const cart = [line(1500, 2)];
    const savings = ellaOrderSavings({
      subtotal: 3000,
      offer: { code: "DIWALI", title: "", validTill: null, discountPercent: 10, discountFlat: null, minOrder: null },
      perks: { known: true, appSubdomain: null, ...perks },
      usePoints: true,
    });
    const message = buildEllaOrderMessage({ cart, total: savings.payable, method: "upi", customer, savings, payOnline: true });
    expect(claimedAmountsFromOrder(message)).toMatchObject({ offerCode: "DIWALI", usesPoints: true });
    const ok = checkOnlinePayAmount({ message, lines: [{ qty: 2, unitPrice: 1500 }], offer, perks });
    expect(ok).toMatchObject({ ok: true, amount: savings.payable });
    // Same text but the code is not a real offer of the shop: the discount is not allowed.
    expect(checkOnlinePayAmount({ message, lines: [{ qty: 2, unitPrice: 1500 }], offer: null, perks }).ok).toBe(false);
  });

  it("refuses when the saved lines can't be priced", () => {
    const message = "STORE ORDER · x · Total ₹500 · Pay ₹500 online";
    expect(checkOnlinePayAmount({ message, lines: [], offer: null, perks: null }).ok).toBe(false);
    expect(checkOnlinePayAmount({ message, lines: [{ qty: 1, unitPrice: null }], offer: null, perks: null }).ok).toBe(false);
  });

  it("takes the store-wide website discount off each price like the store", () => {
    const d = parseStoreDiscount({ storefront_discount: { enabled: true, type: "percent", value: 10 } });
    expect(d).toEqual({ type: "percent", value: 10 });
    expect(storeDiscountedPrice(3200, d)).toBe(2880);
    expect(parseStoreDiscount({ storefront_discount: { enabled: false, type: "percent", value: 10 } })).toBeNull();
    expect(storeDiscountedPrice(200, { type: "amount", value: 300 })).toBe(200);
  });

  it("caps points like the website", () => {
    const perks: ServerPerks = {
      pointsEnabled: true,
      redemptionEnabled: true,
      points: 1000,
      pointValue: 1,
      minPoints: 100,
      maxRedeemPercent: 50,
      minPurchaseForRedemption: 0,
    };
    expect(maxPointsAmount(600, perks)).toBe(300);
    expect(maxPointsAmount(600, { ...perks, points: 50 })).toBe(0);
  });
});
