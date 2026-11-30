import { describe, expect, it, vi } from "vitest";
import { buildCopiedSettings, copyShopSettings, isPointsKey } from "./copyShopSettings";

const source = {
  sale_settings: {
    pos_bill_format: "thermal",
    enable_points_system: true,
    points_rounding: "slab",
    max_points_per_bill: 10000,
    branch_code: "PRCM",
    pos_series_start: "POS/1",
    active_discount_scheme_id: "scheme-of-source",
    pos_shifts: { enabled: true, counters: ["C1"] },
  },
  bill_barcode_settings: { print_format: "a4", fssai_number: "111", upi_id: "src@upi", direct_print_pos_printer: "EPSON" },
  purchase_settings: { show_mrp: true },
  business_name: "PATEL R CHOICE",
  gst_number: "27APYPP0931Q1ZW",
};
const target = {
  sale_settings: { pos_bill_format: "a4", branch_code: "PRCL", pos_series_start: "PRCL/1", only_target: 1 },
  bill_barcode_settings: { print_format: "thermal", fssai_number: "222", upi_id: "prcl@upi" },
  business_name: "OLD",
  gst_number: null,
};

describe("copy settings to other shops", () => {
  it("Sale & POS: source values over the target's, shop's own keys kept", () => {
    const patch = buildCopiedSettings(source, target, ["sale"]);
    expect(patch.sale_settings).toEqual({
      pos_bill_format: "thermal",
      enable_points_system: true,
      points_rounding: "slab",
      max_points_per_bill: 10000,
      branch_code: "PRCL",
      pos_series_start: "PRCL/1",
      only_target: 1,
    });
    expect(Object.keys(patch)).toEqual(["sale_settings"]);
  });

  it("Points only: just the points keys", () => {
    const patch = buildCopiedSettings(source, target, ["points"]);
    expect(patch.sale_settings).toEqual({
      pos_bill_format: "a4",
      branch_code: "PRCL",
      pos_series_start: "PRCL/1",
      only_target: 1,
      enable_points_system: true,
      points_rounding: "slab",
      max_points_per_bill: 10000,
    });
    expect([isPointsKey("min_purchase_for_points"), isPointsKey("pos_bill_format")]).toEqual([true, false]);
  });

  it("printing keeps FSSAI, UPI and printer names; company copies name and GSTIN", () => {
    const patch = buildCopiedSettings(source, target, ["print", "company"]);
    expect(patch.bill_barcode_settings).toEqual({ print_format: "a4", fssai_number: "222", upi_id: "prcl@upi" });
    expect([patch.business_name, patch.gst_number]).toEqual(["PATEL R CHOICE", "27APYPP0931Q1ZW"]);
  });

  it("writes each shop, creates a missing settings row, and reports a refused shop", async () => {
    const rows: Record<string, unknown> = { src: { id: "s0", ...source }, a: { id: "s1", ...target }, b: null, c: { id: "s3" } };
    const update = vi.fn((row: Record<string, unknown>) => ({
      eq: (_c: string, id: string) => Promise.resolve({ error: id === "s3" ? { message: "denied" } : null, row }),
    }));
    const insert = vi.fn(() => Promise.resolve({ error: null }));
    const db = {
      from: () => ({
        select: () => ({ eq: (_c: string, org: string) => ({ maybeSingle: () => Promise.resolve({ data: rows[org], error: null }) }) }),
        update,
        insert,
      }),
    };
    const out = await copyShopSettings(db, "src", ["a", "b", "c", "src"], ["purchase"]);
    expect(out).toEqual([
      { organizationId: "a", ok: true },
      { organizationId: "b", ok: true },
      { organizationId: "c", ok: false, error: "denied" },
    ]);
    expect(insert).toHaveBeenCalledWith({ purchase_settings: { show_mrp: true }, organization_id: "b" });
    await expect(copyShopSettings({ ...db, from: () => ({ ...db.from(), select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) }, "x", ["a"], ["sale"])).rejects.toThrow("Press Save Settings first");
  });
});
