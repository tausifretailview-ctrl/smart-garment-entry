import { describe, expect, it } from "vitest";
import {
  brandedProductIds,
  isSizeGridBrandBarcodeEnabled,
  isUniversalBrandBarcode,
  scannedNewSizeBarcodeProblem,
} from "./sizeGridBrandBarcode";

describe("size grid brand barcode", () => {
  it("is off unless switched on", () => {
    expect(isSizeGridBrandBarcodeEnabled(null)).toBe(false);
    expect(isSizeGridBrandBarcodeEnabled({})).toBe(false);
    expect(isSizeGridBrandBarcodeEnabled({ size_grid_brand_barcode: true })).toBe(true);
  });

  it("treats CAMPUS EANs as universal even when marked generated", () => {
    expect(isUniversalBrandBarcode("8905701035585", "generated")).toBe(true);
    expect(isUniversalBrandBarcode("8905701355102")).toBe(true);
  });

  it("keeps shop-series codes local", () => {
    expect(isUniversalBrandBarcode("930001011", "generated")).toBe(false);
    // 8-digit shop code that happens to pass the EAN-8 check is still local
    expect(isUniversalBrandBarcode("90001001", "generated")).toBe(false);
    expect(isUniversalBrandBarcode("8905701035586", "generated")).toBe(false);
    expect(isUniversalBrandBarcode("", "external")).toBe(false);
    expect(isUniversalBrandBarcode("0000040007427", "generated")).toBe(false);
    // Nike 12-digit UPC
    expect(isUniversalBrandBarcode("191887779575", "generated")).toBe(true);
    expect(isUniversalBrandBarcode("J", "external")).toBe(true);
  });

  it("finds branded products in the grid, ignoring new-size placeholders", () => {
    const ids = brandedProductIds(
      [
        { product_id: "campus", barcode: "8905701035585", barcode_source: "generated" },
        { product_id: "local", barcode: "930001011", barcode_source: "generated" },
        { product_id: "local", barcode: "8905701040084", isCustomSize: true },
        { barcode: "8905701040091" },
      ],
      "fallback",
    );
    expect([...ids].sort()).toEqual(["campus", "fallback"]);
  });

  it("checks a scanned code", () => {
    expect(scannedNewSizeBarcodeProblem(" ", [])).toBe("Scan the barcode");
    expect(scannedNewSizeBarcodeProblem("8905701035585", ["8905701035585"])).toBe("Same barcode scanned twice");
    expect(scannedNewSizeBarcodeProblem("8905701035585", ["x"])).toBeNull();
  });
});
