import { describe, expect, it } from "vitest";
import { brandMrpSalePrice, readBrandMrpDiscounts, readBrandMrpPriceBasis } from "./brandMrpDiscount";

const slab = { enabled: true, threshold: 2625, belowRate: 5 };

describe("brandMrpSalePrice", () => {
  it("matches the Tally bill without GST (1499 @ 35% → 927.95, 1199 @ 30% → 799.33)", () => {
    expect(brandMrpSalePrice({ mrp: 1499, percent: 35, productGst: 5, basis: "exclusive", slab })).toEqual({ kind: "price", price: 927.95, gstPercent: 5 });
    expect(brandMrpSalePrice({ mrp: 1199, percent: 30, productGst: 5, basis: "exclusive", slab })).toEqual({ kind: "price", price: 799.33, gstPercent: 5 });
  });
  it("prices ÷ 1.18 above the slab (Woodland 4995 @ 22%)", () => {
    expect(brandMrpSalePrice({ mrp: 4995, percent: 22, productGst: 5, basis: "exclusive", slab })).toEqual({ kind: "price", price: 3301.78, gstPercent: 18 });
  });
  it("leaves the grey band (discounted MRP 2,625–2,950) alone", () => {
    expect(brandMrpSalePrice({ mrp: 3995, percent: 28, productGst: 5, basis: "exclusive", slab }).kind).toBe("grey");
  });
  it("with GST basis keeps MRP less %", () => {
    expect(brandMrpSalePrice({ mrp: 1499, percent: 35, productGst: 5, basis: "inclusive", slab })).toEqual({ kind: "price", price: 974.35, gstPercent: 5 });
  });
  it("uses the product GST when the slab rule is off", () => {
    expect(brandMrpSalePrice({ mrp: 1000, percent: 30, productGst: 12, basis: "exclusive", slab: { ...slab, enabled: false } })).toEqual({ kind: "price", price: 625, gstPercent: 12 });
  });
  it("no MRP or no % gives nothing", () => {
    expect(brandMrpSalePrice({ mrp: 0, percent: 30, productGst: 5, basis: "exclusive", slab }).kind).toBe("none");
    expect(brandMrpSalePrice({ mrp: 999, percent: 0, productGst: 5, basis: "exclusive", slab }).kind).toBe("none");
  });
});

describe("saved list", () => {
  it("cleans duplicates and zero rows", () => {
    expect(readBrandMrpDiscounts({ brand_mrp_discounts: [{ brand: "DHL", percent: 31.75 }, { brand: "dhl ", percent: 20 }, { brand: "X", percent: 0 }] })).toEqual([{ brand: "DHL", percent: 31.75 }]);
    expect(readBrandMrpDiscounts(null)).toEqual([]);
  });
  it("basis follows the shop's default tax type until saved", () => {
    expect(readBrandMrpPriceBasis({ default_tax_type: "inclusive" })).toBe("inclusive");
    expect(readBrandMrpPriceBasis({})).toBe("exclusive");
    expect(readBrandMrpPriceBasis({ default_tax_type: "inclusive", brand_mrp_price_basis: "exclusive" })).toBe("exclusive");
  });
});
