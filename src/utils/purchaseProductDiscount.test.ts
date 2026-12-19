import { describe, expect, it } from "vitest";
import { productPurchaseDiscountPercent, savedPurchaseLineDiscountPercent } from "./purchaseProductDiscount";

describe("productPurchaseDiscountPercent", () => {
  it("uses a percent discount as it is", () => {
    expect(productPurchaseDiscountPercent({ purchase_discount_type: "percent", purchase_discount_value: 12 }, 500)).toBe(12);
    expect(productPurchaseDiscountPercent({ purchase_discount_type: null, purchase_discount_value: 5 }, 500)).toBe(5);
  });
  it("turns a ₹ discount into the percent of the rate", () => {
    expect(productPurchaseDiscountPercent({ purchase_discount_type: "flat", purchase_discount_value: 50 }, 500)).toBe(10);
    expect(productPurchaseDiscountPercent({ purchase_discount_type: "flat", purchase_discount_value: 100 }, 502.34)).toBe(19.91);
  });
  it("gives 0 with no discount or no rate", () => {
    expect(productPurchaseDiscountPercent({ purchase_discount_type: "flat", purchase_discount_value: 50 }, 0)).toBe(0);
    expect(productPurchaseDiscountPercent({ purchase_discount_value: 0 }, 500)).toBe(0);
    expect(productPurchaseDiscountPercent(undefined, 500)).toBe(0);
  });
  it("never goes above 100%", () => {
    expect(productPurchaseDiscountPercent({ purchase_discount_type: "flat", purchase_discount_value: 900 }, 500)).toBe(100);
  });
});

describe("savedPurchaseLineDiscountPercent", () => {
  it("reads the percent back from the saved total", () => {
    expect(savedPurchaseLineDiscountPercent(502.34, 452.11)).toBe(10);
    expect(savedPurchaseLineDiscountPercent(1000, 875)).toBe(12.5);
  });
  it("is 0 when the total is the full amount, 0, or above", () => {
    expect(savedPurchaseLineDiscountPercent(502.34, 502.34)).toBe(0);
    expect(savedPurchaseLineDiscountPercent(502.34, 0)).toBe(0);
    expect(savedPurchaseLineDiscountPercent(500, 600)).toBe(0);
  });
});
