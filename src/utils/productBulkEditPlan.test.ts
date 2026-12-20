import { describe, expect, it } from "vitest";
import { applyNameEdit, bulkEditPatchIsEmpty, groupByColumns, planBulkProductEdit, type BulkEditProduct } from "./productBulkEditPlan";

const product = (over: Partial<BulkEditProduct> = {}): BulkEditProduct => ({
  id: "p1",
  product_name: "1990",
  brand: "RED CHIEF",
  category: "SHOES",
  style: null,
  size_group_id: null,
  hsn_code: "6403",
  gst_per: 5,
  sale_gst_percent: 5,
  purchase_gst_percent: 5,
  status: "active",
  ...over,
});

describe("applyNameEdit", () => {
  it("replaces text in any case, every time it appears", () => {
    expect(applyNameEdit("rc 1990 RC", { mode: "replace", find: "RC", replace: "RED CHIEF" })).toBe("RED CHIEF 1990 RED CHIEF");
  });
  it("removes text when the replacement is blank and tidies spaces", () => {
    expect(applyNameEdit("1990 (2945) TAN", { mode: "replace", find: "(2945)", replace: "" })).toBe("1990 TAN");
  });
  it("treats special characters as plain text", () => {
    expect(applyNameEdit("A.B A+B", { mode: "replace", find: "A.B", replace: "X" })).toBe("X A+B");
  });
  it("sets, adds before and adds after", () => {
    expect(applyNameEdit("1990", { mode: "set", value: "  NEW  NAME " })).toBe("NEW NAME");
    expect(applyNameEdit("1990", { mode: "prefix", value: "RC" })).toBe("RC 1990");
    expect(applyNameEdit("1990", { mode: "suffix", value: "TAN" })).toBe("1990 TAN");
  });
});

describe("planBulkProductEdit", () => {
  it("lists only real changes, with the old values for undo", () => {
    const [row] = planBulkProductEdit([product()], { brand: "red  chief", category: "GENTS SHOES", sizeGroupId: "g1" }, (id) =>
      id === "g1" ? "6-11" : "No size group",
    );
    expect(row.changes.map((c) => c.label)).toEqual(["Category", "Size group"]);
    expect(row.columns).toEqual({ category: "GENTS SHOES", size_group_id: "g1" });
    expect(row.previous).toEqual({ category: "SHOES", size_group_id: null });
    expect(row.changes[1]).toEqual({ label: "Size group", from: "No size group", to: "6-11" });
  });
  it("sets all three GST columns, and clears a field typed blank", () => {
    const [row] = planBulkProductEdit([product({ sale_gst_percent: 12 })], { gstPercent: 12, brand: "" });
    expect(row.columns).toEqual({ gst_per: 12, purchase_gst_percent: 12, brand: null });
    expect(row.previous.sale_gst_percent).toBeUndefined();
  });
  it("leaves out a product whose name would be empty", () => {
    const [row] = planBulkProductEdit([product()], { name: { mode: "replace", find: "1990", replace: "" }, status: "inactive" });
    expect(row.problem).toBe("Name would be empty");
    expect(row.columns).toEqual({});
  });
  it("knows an empty patch", () => {
    expect(bulkEditPatchIsEmpty({})).toBe(true);
    expect(bulkEditPatchIsEmpty({ sizeGroupId: null })).toBe(false);
  });
});

describe("groupByColumns", () => {
  it("puts products with the same new values together and skips no-change rows", () => {
    const groups = groupByColumns([
      { id: "a", columns: { brand: "X", category: "Y" } },
      { id: "b", columns: { category: "Y", brand: "X" } },
      { id: "c", columns: { brand: "Z" } },
      { id: "d", columns: {} },
    ]);
    expect(groups.map((g) => g.ids)).toEqual([["a", "b"], ["c"]]);
  });
});
