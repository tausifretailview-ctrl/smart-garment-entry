import { describe, expect, it } from "vitest";
import { buildSettingsSavePatch, mergeChangedKeys } from "./settingsSaveMerge";

const cols = { json: ["sale_settings", "report_settings"] as const, plain: ["business_name", "address"] as const };

describe("Settings Save writes only what was changed on the screen", () => {
  it("keeps what was saved meanwhile (copied settings, Pine Labs switch) and applies the form's changes", () => {
    const loaded = { business_name: "PATEL", address: "", sale_settings: { points_rounding: "slab", pos_bill_format: "a4" }, report_settings: {} };
    // The cashier changed one thing on the form:
    const form = { ...loaded, sale_settings: { points_rounding: "slab", pos_bill_format: "thermal" } };
    // Meanwhile the owner copied settings and switched the card machine on:
    const now = { business_name: "PATEL R CHOICE", address: "MAIN ROAD", sale_settings: { points_rounding: "slab_999", pos_bill_format: "a4", pine_labs_enabled: true }, report_settings: { gst_filing: { filed: ["2026-10"] } } };
    const patch = buildSettingsSavePatch(loaded, form, now, cols);
    expect(patch).toEqual({ sale_settings: { points_rounding: "slab_999", pos_bill_format: "thermal", pine_labs_enabled: true } });
  });

  it("writes a changed plain field, and nothing at all when nothing was changed", () => {
    const loaded = { business_name: "A", address: "X", sale_settings: { a: 1 }, report_settings: {} };
    expect(buildSettingsSavePatch(loaded, { ...loaded, address: "Y" }, { ...loaded, business_name: "B" }, cols)).toEqual({ address: "Y" });
    expect(buildSettingsSavePatch(loaded, loaded, { ...loaded, sale_settings: { a: 2 } }, cols)).toEqual({});
  });

  it("a key cleared on the form is removed; nested values are compared whole", () => {
    expect(mergeChangedKeys({ a: 1, b: { x: 1 } }, { b: { x: 2 } }, { a: 1, b: { x: 1 }, c: 3 })).toEqual({ b: { x: 2 }, c: 3 });
    expect(mergeChangedKeys({ a: [1, 2] }, { a: [1, 2] }, { a: [9] })).toEqual({ a: [9] });
  });

  it("a shop with no settings row yet gets the whole form", () => {
    const form = { business_name: "NEW", address: "", sale_settings: { a: 1 }, report_settings: {} };
    expect(buildSettingsSavePatch(null, form, null, cols)).toEqual(form);
  });

  it("a form that never loaded the row does not blank the business details or drop settings", () => {
    const now = { business_name: "JOCKEY STORE", address: "MAIN ROAD", sale_settings: { a: 1, b: 2 }, report_settings: { r: 1 } };
    // Settings opened, the row did not load, the user ticked one switch and saved:
    const form = { business_name: "", address: "", sale_settings: { clean_dashboard: true }, report_settings: {} };
    expect(buildSettingsSavePatch(null, form, now, cols)).toEqual({ sale_settings: { a: 1, b: 2, clean_dashboard: true } });
  });
});
