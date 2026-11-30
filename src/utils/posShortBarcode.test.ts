import { describe, expect, it } from "vitest";
import {
  isPosExactBarcodeRow,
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
