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

  it("keeps each shop's GST filing record, second firm, default size group, bank account and review link", () => {
    const src = {
      report_settings: { gst_filing: { filed: { "2026-10": { arn: "MAIN" } } }, second_firm: { name: "MAIN 2" }, low_stock_alert: true },
      product_settings: { default_size_group: "size-group-of-main", show_hsn: true },
      sale_settings: { bank_details: { account: "MAIN-ACC" }, show_bank_details: true },
      bill_barcode_settings: { google_review_link: "https://g.page/main", print_format: "a4" },
    };
    const tgt = {
      report_settings: { gst_filing: { filed: { "2026-10": { arn: "BRANCH" } } }, second_firm: { name: "BRANCH 2" } },
      product_settings: { default_size_group: "size-group-of-branch" },
      sale_settings: { bank_details: { account: "BRANCH-ACC" } },
      bill_barcode_settings: { google_review_link: "https://g.page/branch" },
    };
    const patch = buildCopiedSettings(src, tgt, ["reports", "product", "sale", "print"]);
    expect(patch.report_settings).toEqual({ gst_filing: { filed: { "2026-10": { arn: "BRANCH" } } }, second_firm: { name: "BRANCH 2" }, low_stock_alert: true });
    expect(patch.product_settings).toEqual({ default_size_group: "size-group-of-branch", show_hsn: true });
    expect(patch.sale_settings).toEqual({ bank_details: { account: "BRANCH-ACC" }, show_bank_details: true });
    expect(patch.bill_barcode_settings).toEqual({ google_review_link: "https://g.page/branch", print_format: "a4" });
  });

  it("writes each shop, creates a missing settings row, and reports a refused shop", async () => {
    const rows: Record<string, unknown> = { src: { id: "s0", ...source }, a: { id: "s1", ...target }, b: null, c: { id: "s3" } };
    const writes: Array<[string, string | null, unknown]> = [];
    const store = {
      read: vi.fn(async (org: string) => rows[org] as never),
      write: vi.fn(async (org: string, id: string | null, patch: Record<string, unknown>) => {
        if (id === "s3") throw { message: "denied" };
        writes.push([org, id, patch]);
      }),
    };
    const out = await copyShopSettings(store, "src", ["a", "b", "c", "src"], ["purchase"]);
    expect(out).toEqual([
      { organizationId: "a", ok: true },
      { organizationId: "b", ok: true },
      { organizationId: "c", ok: false, error: "denied" },
    ]);
    expect(writes).toEqual([
      ["a", "s1", { purchase_settings: { show_mrp: true } }],
      ["b", null, { purchase_settings: { show_mrp: true } }],
    ]);
    await expect(copyShopSettings({ read: async () => null, write: vi.fn() }, "x", ["a"], ["sale"])).rejects.toThrow(
      "Press Save Settings first",
    );
  });
});
