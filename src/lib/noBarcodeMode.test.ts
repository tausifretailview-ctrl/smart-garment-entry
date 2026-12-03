import { describe, expect, it } from "vitest";
import {
  barcodeSourceForNewRow,
  isAutoBarcodeMode,
  isNoBarcodeMode,
  readSameBarcodeSeries,
  isNoBarcodeVariant,
  readBarcodeMode,
} from "./noBarcodeMode";
import { applyWholesaleSetup, readBusinessType } from "./businessType";

describe("wholesale, no barcode", () => {
  it("reads the mode; only Auto Generate makes barcodes", () => {
    expect(readBarcodeMode(null)).toBe("auto");
    expect(readBarcodeMode({ purchase_settings: { barcode_mode: "none" } })).toBe("none");
    expect(isNoBarcodeMode({ purchase_settings: { barcode_mode: "scan" } })).toBe(false);
    expect([isAutoBarcodeMode("auto"), isAutoBarcodeMode(undefined), isAutoBarcodeMode("scan"), isAutoBarcodeMode("none")]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("rows made without a barcode are marked 'none'; a typed barcode is kept as it would be", () => {
    expect(barcodeSourceForNewRow("none", "", () => "generated")).toBe("none");
    expect(barcodeSourceForNewRow("none", "8901234567890", () => "external")).toBe("external");
    expect(barcodeSourceForNewRow("auto", "", () => "generated")).toBe("generated");
    expect(isNoBarcodeVariant({ barcode_source: "none" })).toBe(true);
    expect(isNoBarcodeVariant({ barcode_source: "generated" })).toBe(false);
  });

  it("wholesale setup: no barcode, no sizes, colour on, no barcode prompt; other settings kept", () => {
    const after = applyWholesaleSetup({
      product_settings: { fields: { color: { label: "Shade", enabled: false } } },
      purchase_settings: { barcode_mode: "auto", show_mrp: true },
      bill_barcode_settings: { enable_barcode_prompt: true },
    });
    expect(readBusinessType(after)).toBe("wholesale");
    expect(after.product_settings?.default_size_group).toBe("none");
    expect(after.product_settings?.fields?.color).toEqual({ label: "Shade", enabled: true });
    expect(after.purchase_settings).toEqual({ barcode_mode: "none", show_mrp: true, track_batch_expiry: false });
    expect(after.bill_barcode_settings?.enable_barcode_prompt).toBe(false);
  });
});

describe("business type Wholesale alone means no barcode (Dec 2026)", () => {
  it("chosen and saved without Apply wholesale setup: still no barcode", () => {
    const settings = { product_settings: { business_type: "wholesale" }, purchase_settings: { barcode_mode: "auto" } };
    expect(readBarcodeMode(settings)).toBe("none");
    expect(isNoBarcodeMode(settings)).toBe(true);
    expect(isNoBarcodeMode({ product_settings: { business_type: "wholesale" }, purchase_settings: null })).toBe(true);
    expect(readBarcodeMode({ product_settings: { business_type: "garment" }, purchase_settings: { barcode_mode: "scan" } })).toBe("scan");
  });
});

describe("readSameBarcodeSeries", () => {
  it("only an explicit true switches it on", () => {
    expect(readSameBarcodeSeries({ purchase_settings: { same_barcode_series: true } })).toBe(true);
    expect(readSameBarcodeSeries({ purchase_settings: { same_barcode_series: "true" } })).toBe(false);
    expect(readSameBarcodeSeries({ purchase_settings: {} })).toBe(false);
    expect(readSameBarcodeSeries(null)).toBe(false);
  });
});
