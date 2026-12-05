import { describe, expect, it } from "vitest";
import {
  variantSaleForNewMrp,
  applyPurchaseMarkupPricing,
  calcMarkedUpPrice,
  calcSaleFromMrp,
  normalizePricingSaleDiscPercent,
  saleDiscPercentFromMrp,
} from "./productPricingCalc";

describe("productPricingCalc", () => {
  describe("worked example (show_mrp on)", () => {
    it("Purchase 500 + Markup 100% → MRP 1000", () => {
      expect(calcMarkedUpPrice(500, 100)).toBe(1000);
    });

    it("MRP 1000 + Sale Disc 20% → Sale 800", () => {
      expect(calcSaleFromMrp(1000, 20)).toBe(800);
    });

    it("full chain via applyPurchaseMarkupPricing", () => {
      const r = applyPurchaseMarkupPricing({
        showMrp: true,
        purchasePrice: 500,
        markupPercent: 100,
        saleDiscPercent: 20,
      });
      expect(r.mrp).toBe(1000);
      expect(r.salePrice).toBe(800);
    });

    it("Pur/Markup change recomputes MRP then Sale; disc alone does not change MRP", () => {
      const afterMarkup = applyPurchaseMarkupPricing({
        showMrp: true,
        purchasePrice: 500,
        markupPercent: 100,
        saleDiscPercent: 0,
      });
      expect(afterMarkup.mrp).toBe(1000);
      expect(afterMarkup.salePrice).toBe(1000);

      // Disc-only: sale from existing MRP — MRP unchanged
      expect(calcSaleFromMrp(afterMarkup.mrp!, 20)).toBe(800);
      expect(afterMarkup.mrp).toBe(1000);
    });
  });

  describe("show_mrp off — legacy Markup → Sale direct", () => {
    it("Purchase 500 + Markup 100% → Sale 1000, no mrp key", () => {
      const r = applyPurchaseMarkupPricing({
        showMrp: false,
        purchasePrice: 500,
        markupPercent: 100,
        saleDiscPercent: 20, // must be ignored
      });
      expect(r.mrp).toBeUndefined();
      expect(r.salePrice).toBe(1000);
    });

    it("matches Math.round(pur * (1 + markup/100))", () => {
      expect(calcMarkedUpPrice(333, 33)).toBe(Math.round(333 * (1 + 33 / 100)));
    });
  });

  describe("Math.round money convention", () => {
    it("rounds mid values", () => {
      // 100 * 1.155 = 115.5 → 116
      expect(calcMarkedUpPrice(100, 15.5)).toBe(116);
      // 999 * 0.9 = 899.1 → 899
      expect(calcSaleFromMrp(999, 10)).toBe(899);
    });

    it("treats non-finite disc as 0", () => {
      expect(calcSaleFromMrp(1000, Number.NaN)).toBe(1000);
    });
  });

  it("normalizePricingSaleDiscPercent is for labels, not POS sale_discount_value", () => {
    expect(normalizePricingSaleDiscPercent("25")).toBe(25);
    expect(normalizePricingSaleDiscPercent("")).toBeNull();
    expect(normalizePricingSaleDiscPercent(0)).toBeNull();
  });
});

describe("saleDiscPercentFromMrp", () => {
  it("works the Sale Disc % back from MRP and Sale Price", () => {
    expect(saleDiscPercentFromMrp(1500, 1300)).toBe("13.33");
    expect(saleDiscPercentFromMrp(1000, 800)).toBe("20");
    expect(saleDiscPercentFromMrp(999, 499)).toBe("50.05");
  });
  it("gives back the same sale price through calcSaleFromMrp", () => {
    for (const [mrp, sale] of [[1500, 1300], [999, 749], [2499, 1999], [350, 299]]) {
      expect(calcSaleFromMrp(mrp, parseFloat(saleDiscPercentFromMrp(mrp, sale)))).toBe(sale);
    }
  });
  it("is blank when there is nothing to show", () => {
    expect(saleDiscPercentFromMrp(1500, 1500)).toBe("");
    expect(saleDiscPercentFromMrp(1500, 1600)).toBe("");
    expect(saleDiscPercentFromMrp(0, 1300)).toBe("");
    expect(saleDiscPercentFromMrp(undefined, 1300)).toBe("");
    expect(saleDiscPercentFromMrp(1500, undefined)).toBe("");
    expect(saleDiscPercentFromMrp(1500, 0)).toBe("");
  });
});

describe("variantSaleForNewMrp (Variant Details MRP → Sale Disc % → Sale Price)", () => {
  it("keeps the row's discount when MRP changes", () => {
    expect(variantSaleForNewMrp({ newMrp: 2300, oldMrp: 2250, salePrice: 1304 })).toBe(1333);
    expect(variantSaleForNewMrp({ newMrp: 1500, oldMrp: 1449, salePrice: 1449 })).toBe(1500);
  });
  it("uses the typed Sale Disc % first", () => {
    expect(variantSaleForNewMrp({ newMrp: 2000, oldMrp: 1000, salePrice: 900, typedDisc: "20" })).toBe(1600);
  });
  it("a row with no sale price takes the form's Sale Disc %", () => {
    expect(variantSaleForNewMrp({ newMrp: 1000, oldMrp: null, salePrice: 0, formDisc: "10" })).toBe(900);
    expect(variantSaleForNewMrp({ newMrp: 1000, oldMrp: null, salePrice: undefined })).toBe(1000);
  });
  it("leaves a sale price typed without an MRP, or above the old MRP, alone", () => {
    expect(variantSaleForNewMrp({ newMrp: 1000, oldMrp: null, salePrice: 800 })).toBeNull();
    expect(variantSaleForNewMrp({ newMrp: 1000, oldMrp: 700, salePrice: 800 })).toBeNull();
    expect(variantSaleForNewMrp({ newMrp: 0, oldMrp: 700, salePrice: 600 })).toBeNull();
  });
});
