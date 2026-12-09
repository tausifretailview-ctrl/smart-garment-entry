import { describe, expect, it } from "vitest";
import {
  applyStorefrontDiscount,
  parseStorefrontDiscount,
  parseStorefrontDiscountSetting,
  storefrontDiscountedPrice,
  storefrontDiscountLabel,
} from "./storefrontDiscount";
import type { PublicStorefrontProduct } from "./websiteTypes";

describe("storefront discount setting", () => {
  it("is off by default and when switched off", () => {
    expect(parseStorefrontDiscount(null)).toBeNull();
    expect(parseStorefrontDiscount({})).toBeNull();
    expect(parseStorefrontDiscount({ storefront_discount: { enabled: false, type: "amount", value: 300 } })).toBeNull();
    expect(parseStorefrontDiscount({ storefront_discount: { enabled: true, type: "amount", value: 0 } })).toBeNull();
  });
  it("reads % and ₹ and caps a percentage at 90", () => {
    expect(parseStorefrontDiscount({ storefront_discount: { enabled: true, type: "amount", value: "300" } })).toEqual({ type: "amount", value: 300 });
    expect(parseStorefrontDiscount({ storefront_discount: { enabled: true, type: "percent", value: 10 } })).toEqual({ type: "percent", value: 10 });
    expect(parseStorefrontDiscountSetting({ storefront_discount: { enabled: true, type: "percent", value: 150 } }).value).toBe(90);
    expect(parseStorefrontDiscountSetting({ storefront_discount: { enabled: true, type: "odd", value: 5 } }).type).toBe("percent");
  });
  it("labels the offer", () => {
    expect(storefrontDiscountLabel({ type: "amount", value: 300 })).toBe("₹300 off");
    expect(storefrontDiscountLabel({ type: "amount", value: 1500 })).toBe("₹1,500 off");
    expect(storefrontDiscountLabel({ type: "percent", value: 10 })).toBe("10% off");
    expect(storefrontDiscountLabel({ type: "percent", value: 12.5 })).toBe("12.5% off");
  });
});

describe("storefrontDiscountedPrice", () => {
  it("takes ₹ or % off in whole rupees", () => {
    expect(storefrontDiscountedPrice(14300, { type: "amount", value: 300 })).toBe(14000);
    expect(storefrontDiscountedPrice(14300, { type: "percent", value: 10 })).toBe(12870);
    expect(storefrontDiscountedPrice(999, { type: "percent", value: 15 })).toBe(849);
  });
  it("never makes a product free; no price stays no price", () => {
    expect(storefrontDiscountedPrice(250, { type: "amount", value: 300 })).toBe(250);
    expect(storefrontDiscountedPrice(300, { type: "amount", value: 300 })).toBe(300);
    expect(storefrontDiscountedPrice(null, { type: "amount", value: 300 })).toBeNull();
    expect(storefrontDiscountedPrice(500, null)).toBe(500);
  });
});

describe("applyStorefrontDiscount", () => {
  const product = (price: number | null): PublicStorefrontProduct => ({
    id: "w1", product_id: "p1", name: "A", brand: null, category: null, display_order: 1, display_price: price,
    photo_urls: [], stock_status: "in_stock", stock_left: 3,
    variants: [{ id: "v1", size: "M", color: null, display_price: price, stock_status: "in_stock", stock_left: 3 }],
  });
  it("lowers the listing and size prices and keeps the old price", () => {
    const [p] = applyStorefrontDiscount([product(14300)], { type: "amount", value: 300 });
    expect(p.display_price).toBe(14000);
    expect(p.original_price).toBe(14300);
    expect(p.discount_label).toBe("₹300 off");
    expect(p.variants[0].display_price).toBe(14000);
    expect(p.variants[0].original_price).toBe(14300);
  });
  it("leaves products unchanged with no discount or when it does not apply", () => {
    const list = [product(14300)];
    expect(applyStorefrontDiscount(list, null)).toBe(list);
    const [cheap] = applyStorefrontDiscount([product(200)], { type: "amount", value: 300 });
    expect(cheap.display_price).toBe(200);
    expect(cheap.original_price).toBeNull();
    expect(cheap.discount_label).toBeNull();
    const [none] = applyStorefrontDiscount([product(null)], { type: "percent", value: 10 });
    expect(none.display_price).toBeNull();
    expect(none.original_price).toBeNull();
  });
});
