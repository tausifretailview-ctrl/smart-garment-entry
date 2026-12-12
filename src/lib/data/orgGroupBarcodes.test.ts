import { describe, expect, it, vi } from "vitest";
import {
  OrgGroupBarcodesSqlMissing,
  describeConflict,
  fetchGroupBarcodeForProductName,
  fillBlankBarcodesWithGroupBarcode,
  fetchOrgGroupBarcodes,
  isMissingOrgGroupBarcodesSql,
  parseSeriesStart,
  setOrgGroupBarcodes,
  toOrgGroupBarcodes,
} from "./orgGroupBarcodes";

/** Common barcode series for a shop group (SQL 175): one series, one product per barcode. */
const raw = {
  share_barcodes: true,
  highest_used: 35558,
  next_barcode: 35559,
  missing_count: 35230,
  first_missing: 2,
  conflicts: {
    count: 1,
    list: [{ barcode: "1", items: [{ shop: "PRCL", product_name: "OCTAVE T-SHIRT 2501" }, { shop: "PRCW", product_name: "ST KURTIS" }] }],
  },
  main_organization_id: "main-1",
  main_name: "PATEL R CHOICE",
  can_switch: true,
  shops: 6,
};

describe("common barcode series: reading the group's setting", () => {
  it("reads what the database returns; a shop in no group gives null", () => {
    expect(toOrgGroupBarcodes(raw)).toEqual(raw);
    expect(toOrgGroupBarcodes(null)).toBeNull();
    expect(toOrgGroupBarcodes({})).toBeNull();
  });

  it("anything not plainly true is off; missing numbers default safely", () => {
    const r = toOrgGroupBarcodes({ main_organization_id: "m", share_barcodes: "yes", can_switch: 1, highest_used: null });
    expect(r).toMatchObject({
      share_barcodes: false,
      can_switch: false,
      highest_used: null,
      next_barcode: 1,
      missing_count: 0,
      first_missing: null,
      conflicts: { count: 0, list: [] },
      main_name: "the main shop",
    });
    // No missing numbers: no "first missing" shown even if the database sent one.
    expect(toOrgGroupBarcodes({ ...raw, missing_count: 0 })?.first_missing).toBeNull();
  });

  it("before SQL 175 is run it says so instead of failing", async () => {
    const db = { rpc: vi.fn(async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.get_org_group_barcodes" } })) };
    await expect(fetchOrgGroupBarcodes(db, "o1")).rejects.toBeInstanceOf(OrgGroupBarcodesSqlMissing);
    await expect(setOrgGroupBarcodes(db, "o1", true)).rejects.toBeInstanceOf(OrgGroupBarcodesSqlMissing);
    expect(isMissingOrgGroupBarcodesSql({ code: "42883" })).toBe(true);
    expect(isMissingOrgGroupBarcodesSql({ code: "42501", message: "Only an admin of the main shop can change Common barcode series" })).toBe(false);
    expect(isMissingOrgGroupBarcodesSql(null)).toBe(false);
  });
});

describe("common barcode series: the switch", () => {
  it("sends on / off and where the series starts", async () => {
    const rpc = vi.fn(async () => ({ data: raw, error: null }));
    const db = { rpc };
    await setOrgGroupBarcodes(db, "shop-b", true);
    expect(rpc).toHaveBeenLastCalledWith("set_org_group_barcodes", { p_organization_id: "shop-b", p_share: true, p_next: null, p_fill_gaps: false });
    await setOrgGroupBarcodes(db, "shop-b", true, { kind: "fill_gaps" });
    expect(rpc).toHaveBeenLastCalledWith("set_org_group_barcodes", { p_organization_id: "shop-b", p_share: true, p_next: null, p_fill_gaps: true });
    await setOrgGroupBarcodes(db, "shop-b", true, { kind: "from", next: 3560 });
    expect(rpc).toHaveBeenLastCalledWith("set_org_group_barcodes", { p_organization_id: "shop-b", p_share: true, p_next: 3560, p_fill_gaps: false });
    await setOrgGroupBarcodes(db, "shop-b", false);
    expect(rpc).toHaveBeenLastCalledWith("set_org_group_barcodes", { p_organization_id: "shop-b", p_share: false, p_next: null, p_fill_gaps: false });
  });

  it("passes the database's refusal on in its own words", async () => {
    const db = { rpc: vi.fn(async () => ({ data: null, error: { code: "42501", message: "Only an admin of the main shop can change Common barcode series" } })) };
    await expect(setOrgGroupBarcodes(db, "shop-b", true)).rejects.toThrow("Only an admin of the main shop");
  });

  it("a typed start number is a whole number from 1 to 9,999,999", () => {
    expect(parseSeriesStart(" 3560 ")).toBe(3560);
    expect(parseSeriesStart("1")).toBe(1);
    expect(parseSeriesStart("0")).toBeNull();
    expect(parseSeriesStart("10000000")).toBeNull();
    expect(parseSeriesStart("35.5")).toBeNull();
    expect(parseSeriesStart("abc")).toBeNull();
    expect(parseSeriesStart("")).toBeNull();
  });

  it("describes a barcode used for two products", () => {
    expect(describeConflict(raw.conflicts.list[0])).toBe("Barcode 1: OCTAVE T-SHIRT 2501 (PRCL), ST KURTIS (PRCW)");
  });
});

describe("common barcode series: a new price keeps the product's barcode (SQL 176)", () => {
  const db = (result: { data: unknown; error: { code?: string; message?: string } | null }) => {
    const rpc = vi.fn(async () => result);
    return { db: { rpc }, rpc };
  };

  it("asks for the trimmed name in this shop and returns the barcode", async () => {
    const { db: d, rpc } = db({ data: "95", error: null });
    await expect(fetchGroupBarcodeForProductName(d, "shop-1", "  KURTI 95 ")).resolves.toBe("95");
    expect(rpc).toHaveBeenCalledWith("org_group_barcode_for_name", {
      p_organization_id: "shop-1",
      p_product_name: "KURTI 95",
    });
  });

  it("null when there is no barcode yet, the name is empty, or SQL 176 is not run", async () => {
    await expect(fetchGroupBarcodeForProductName(db({ data: null, error: null }).db, "s", "X")).resolves.toBeNull();
    const { db: d, rpc } = db({ data: "1", error: null });
    await expect(fetchGroupBarcodeForProductName(d, "s", "   ")).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    await expect(
      fetchGroupBarcodeForProductName(db({ data: null, error: { code: "PGRST202", message: "not found" } }).db, "s", "X"),
    ).resolves.toBeNull();
  });

  it("other errors are not hidden", async () => {
    await expect(
      fetchGroupBarcodeForProductName(db({ data: null, error: { code: "42501", message: "Not a member of this shop" } }).db, "s", "X"),
    ).rejects.toThrow("Not a member of this shop");
  });

  it("fills only blank barcodes", () => {
    const rows = [{ barcode: "" }, { barcode: "8901234567890" }, { barcode: null }];
    const filled = fillBlankBarcodesWithGroupBarcode(rows, "95", (r, b) => ({ ...r, barcode: b, src: "group" }));
    expect(filled).toEqual([0, 2]);
    expect(rows.map((r) => r.barcode)).toEqual(["95", "8901234567890", "95"]);
    expect(fillBlankBarcodesWithGroupBarcode([{ barcode: "" }], null, (r) => r)).toEqual([]);
  });
});
