import { describe, expect, it } from "vitest";
import { pagePointsView } from "./pagePoints";

const base = {
  ok: true,
  enabled: true,
  has_customer: true,
  balance: 750,
  total_earned: 900,
  total_used: 150,
  bill_earned: 300,
  bill_used: 150,
  rules: {
    points_ratio_amount: 1000,
    points_per_ratio: 100,
    min_purchase_for_points: null,
    enable_points_redemption: true,
    points_redemption_value: 0.5,
    min_points_for_redemption: 200,
    max_redemption_percent: null,
    points_expiry_months: 12,
    no_points_on_discount: null,
    shop_earns_no_points: null,
  },
};

describe("points on the customer's bill page", () => {
  it("shows the balance, its worth, this bill's points and the shop's rule", () => {
    expect(pagePointsView(base)).toEqual({
      balance: 750,
      worth: 375,
      billEarned: 300,
      billUsed: 150,
      totalEarned: 900,
      totalUsed: 150,
      rules: [
        "Every ₹1,000 you spend earns 100 points.",
        "1 point = ₹0.5 off at billing once you have 200 points, up to 50% of a bill. Just tell the cashier.",
        "Points not used within 12 months expire.",
      ],
    });
  });

  it("nothing to show: no answer, an old database, points off, no customer on the bill", () => {
    for (const raw of [null, undefined, "x", {}, { ok: false }, { ok: true, enabled: false }, { ...base, has_customer: false }]) {
      expect(pagePointsView(raw)).toBeNull();
    }
  });

  it("a shop that does not take points back shows no worth and no redeem line", () => {
    const view = pagePointsView({ ...base, rules: { ...base.rules, enable_points_redemption: false, points_expiry_months: 0 } });
    expect(view?.worth).toBe(0);
    expect(view?.rules).toEqual(["Every ₹1,000 you spend earns 100 points."]);
  });

  it("says when discounted bills, or this shop's bills, earn nothing", () => {
    const disc = pagePointsView({ ...base, rules: { ...base.rules, no_points_on_discount: true, min_purchase_for_points: 500, points_per_ratio: 1 } });
    expect(disc?.rules[0]).toBe("Every ₹1,000 you spend earns 1 point (on bills over ₹500). Bills with a discount earn no points.");
    const shop = pagePointsView({ ...base, rules: { ...base.rules, shop_earns_no_points: true } });
    expect(shop?.rules[0]).toBe("Bills at this shop do not earn points. You can use your points here.");
  });

  it("odd figures never break the page", () => {
    const view = pagePointsView({ ...base, balance: "740.6", bill_earned: -5, bill_used: null, rules: "oops" });
    expect([view?.balance, view?.billEarned, view?.billUsed]).toEqual([741, 0, 0]);
    expect(view?.rules).toEqual(["Every ₹100 you spend earns 1 point."]);
  });
});
