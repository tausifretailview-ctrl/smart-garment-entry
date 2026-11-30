import { describe, expect, it } from "vitest";
import {
  isPosExactBarcodeRow,
  parsePosBarcodePriceTerm,
  posVariantHasPrice,
  posEnterShouldUseExactBarcode,
  posSearchRowsExactBarcodeFirst,
  shouldPosEnterUseExactBarcodeLookup,
} from "./posBarcodeCartLookup";

const row = (barcode: string, displayBarcode?: string) => ({ variant: { barcode }, displayBarcode, id: barcode + (displayBarcode ?? "") });

describe("POS short barcodes (195, 1) with several prices", () => {
  it("a row is the typed code's own barcode only on an exact match", () => {
    expect(isPosExactBarcodeRow("195", row("195"))).toBe(true);
    expect(isPosExactBarcodeRow("195", row("1950"))).toBe(false);
    expect(isPosExactBarcodeRow(" ab12 ", row("AB12"))).toBe(true);
    expect(isPosExactBarcodeRow("195", row("8000195", "195"))).toBe(true);
  });

  it("Enter with the list open uses the exact lookup when the code is a real barcode", () => {
    expect(posEnterShouldUseExactBarcode("195", [row("1950"), row("195")])).toBe(true);
    expect(posEnterShouldUseExactBarcode("1", [row("1")])).toBe(true);
    expect(posEnterShouldUseExactBarcode("195", [row("1950"), row("21950")])).toBe(false);
    expect(posEnterShouldUseExactBarcode("cotton shirt", [row("cotton shirt")])).toBe(false);
    expect(posEnterShouldUseExactBarcode("", [row("")])).toBe(false);
  });

  it("the list shows the exact barcode's rows first, in their order", () => {
    const list = [row("1950"), row("195"), row("21950"), row("195", undefined)];
    list[3] = { ...list[3], id: "195b" };
    expect(posSearchRowsExactBarcodeFirst("195", list).map((r) => r.id)).toEqual(["195", "195b", "1950", "21950"]);
    expect(posSearchRowsExactBarcodeFirst("777", list).map((r) => r.id)).toEqual(list.map((r) => r.id));
  });

  it("2–7 digit codes already take the exact lookup on Enter; one digit does not (quick service unless a real barcode)", () => {
    expect(shouldPosEnterUseExactBarcodeLookup("195")).toBe(true);
    expect(shouldPosEnterUseExactBarcodeLookup("1255")).toBe(true);
    expect(shouldPosEnterUseExactBarcodeLookup("1")).toBe(false);
  });
});

describe("POS barcode + sale price (195 1499, 195-1499)", () => {
  it("reads the barcode and the price; a name + price search is not taken", () => {
    expect(parsePosBarcodePriceTerm("195 1499")).toEqual({ code: "195", price: 1499, spaced: true });
    expect(parsePosBarcodePriceTerm("195-1499")).toEqual({ code: "195", price: 1499, spaced: false });
    expect(parsePosBarcodePriceTerm(" 195 - 1499.50 ")).toEqual({ code: "195", price: 1499.5, spaced: false });
    expect(parsePosBarcodePriceTerm("AB12-999")).toEqual({ code: "AB12", price: 999, spaced: false });
    expect(parsePosBarcodePriceTerm("top 1350")).toBeNull();
    expect(parsePosBarcodePriceTerm("195")).toBeNull();
    expect(parsePosBarcodePriceTerm("195 0")).toBeNull();
    expect(parsePosBarcodePriceTerm("top black 1350")).toBeNull();
  });

  it("an item is at a price by its sale price, or its MRP", () => {
    expect(posVariantHasPrice({ sale_price: 1499, mrp: 1999 }, null, 1499)).toBe(true);
    expect(posVariantHasPrice({ sale_price: 1499, mrp: 1999 }, null, 1999)).toBe(true);
    expect(posVariantHasPrice({ sale_price: 1499, mrp: 1999 }, null, 1299)).toBe(false);
    expect(posVariantHasPrice({ sale_price: 0, mrp: null }, { default_sale_price: 800 }, 800)).toBe(true);
  });

  it("the list puts the item at the typed price first, then the barcode's other prices", () => {
    const r = (id: string, barcode: string, sale_price: number) => ({ id, variant: { barcode, sale_price, mrp: sale_price } });
    const list = [r("x", "1950", 1499), r("a", "195", 999), r("b", "195", 1499), r("c", "195", 1299)];
    expect(posSearchRowsExactBarcodeFirst("195 1499", list).map((x) => x.id)).toEqual(["b", "a", "c", "x"]);
    expect(posEnterShouldUseExactBarcode("195 1499", list)).toBe(true);
    expect(posEnterShouldUseExactBarcode("top 1350", list)).toBe(false);
  });
});
