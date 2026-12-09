import { describe, expect, it } from "vitest";
import {
  clampSaleReturnDiscount,
  isMissingSaleReturnExtraColumn,
  saleReturnLinePricing,
  saleReturnPriceAfterDiscount,
  withoutSaleReturnExtraColumns,
} from "./saleReturnLineDiscount";

describe("Sale Return line discount", () => {
  it("keeps Disc % between 0 and 100", () => {
    expect(clampSaleReturnDiscount("")).toBe(0);
    expect(clampSaleReturnDiscount(-5)).toBe(0);
    expect(clampSaleReturnDiscount("12.345")).toBe(12.35);
    expect(clampSaleReturnDiscount(150)).toBe(100);
  });

  it("price after discount to the paisa", () => {
    expect(saleReturnPriceAfterDiscount(300, 20)).toBe(240);
    expect(saleReturnPriceAfterDiscount(299, 25)).toBe(224.25);
    expect(saleReturnPriceAfterDiscount(299, 0)).toBe(299);
  });

  it("not on a bill: sale price less the customer's brand discount", () => {
    expect(saleReturnLinePricing({ fromSale: null, salePrice: 300, brandDiscountPercent: 20, useOriginalPrice: false, mrp: 349 })).toEqual({
      unitPrice: 240, basePrice: 300, discountPercent: 20, mrp: 349,
    });
  });

  it("on a bill: what was paid, with the bill line's rate and Disc %", () => {
    expect(
      saleReturnLinePricing({
        fromSale: { price: 216.93, originalPrice: 299, discountPercent: 25, mrp: 299 },
        salePrice: 299, brandDiscountPercent: 20, useOriginalPrice: false,
      }),
    ).toEqual({ unitPrice: 216.93, basePrice: 299, discountPercent: 25, mrp: 299 });
  });

  it("'return at the price before discount': that price, no discount", () => {
    expect(
      saleReturnLinePricing({ fromSale: { price: 299, originalPrice: 299, discountPercent: 25 }, salePrice: 299, brandDiscountPercent: 20, useOriginalPrice: true }),
    ).toMatchObject({ unitPrice: 299, basePrice: 299, discountPercent: 0 });
  });

  it("before SQL 170: spots the unknown column and saves without the new keys", () => {
    expect(isMissingSaleReturnExtraColumn({ code: "PGRST204", message: "Could not find the 'mrp' column of 'sale_return_items'" })).toBe(true);
    expect(isMissingSaleReturnExtraColumn({ code: "42703", message: 'column "discount_percent" does not exist' })).toBe(true);
    expect(isMissingSaleReturnExtraColumn({ code: "23505", message: "duplicate key" })).toBe(false);
    expect(withoutSaleReturnExtraColumns([{ unit_price: 1, mrp: 2, price_before_discount: 3, discount_percent: 4 }])).toEqual([{ unit_price: 1 }]);
  });
});
