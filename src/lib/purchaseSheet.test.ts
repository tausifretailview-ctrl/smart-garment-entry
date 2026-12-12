import { describe, expect, it } from "vitest";
import {
  sheetSaleDiscShown,
  sheetSaleFromMrp,
  applySheetProductResults,
  defaultSheetColumns,
  isPurchaseSheetEnabled,
  isSheetNewLine,
  readSheetColumns,
  sheetDefaultSuggestion,
  sheetGroupSuggestions,
  sheetSuggestionOptionsLabel,
  sheetLineFromVariant,
  sheetColumnsWithHsnOnce,
  sheetLineProblems,
  sheetLinesToMasterRows,
  type SheetLine,
} from "./purchaseSheet";

const line = (p: Partial<SheetLine>): SheetLine => ({
  temp_id: "t", product_id: "", sku_id: "", product_name: "", size: "", qty: 1, pur_price: 0, sale_price: 0, mrp: 0,
  gst_per: 5, hsn_code: "", barcode: "", discount_percent: 0, line_total: 0, ...p,
});

describe("Excel-style purchase sheet", () => {
  it("is off unless Settings → Purchase turns it on", () => {
    expect(isPurchaseSheetEnabled(null)).toBe(false);
    expect(isPurchaseSheetEnabled({ purchase_settings: {} })).toBe(false);
    expect(isPurchaseSheetEnabled({ purchase_settings: { excel_style_entry: true } })).toBe(true);
  });

  it("columns: default GST % and Disc % (+ MRP when used); a saved choice is kept, junk ignored", () => {
    expect(defaultSheetColumns(false)).toEqual(["hsn_code", "gst_per", "discount_percent"]);
    expect(defaultSheetColumns(true)).toEqual(["hsn_code", "mrp", "gst_per", "discount_percent"]);
    expect(defaultSheetColumns(true, false)).toEqual(["mrp", "gst_per", "discount_percent"]);
    expect(readSheetColumns(null, ["mrp"])).toEqual(["mrp"]);
    expect(readSheetColumns("{bad", ["mrp"])).toEqual(["mrp"]);
    expect(readSheetColumns('["brand","nope","size"]', [])).toEqual(["brand", "size"]);
    expect(readSheetColumns("[]", ["mrp"])).toEqual([]);
  });

  it("HSN is added once to a column choice saved before it was a default", () => {
    expect(sheetColumnsWithHsnOnce(["brand", "mrp"], false, true)).toEqual(["brand", "mrp", "hsn_code"]);
    // Already added once (the user may have unticked it since), shop has HSN off, or already there.
    expect(sheetColumnsWithHsnOnce(["brand"], true, true)).toEqual(["brand"]);
    expect(sheetColumnsWithHsnOnce(["brand"], false, false)).toEqual(["brand"]);
    const withHsn = ["hsn_code", "gst_per"] as const;
    expect(sheetColumnsWithHsnOnce([...withHsn], false, true)).toEqual(["hsn_code", "gst_per"]);
  });

  it("only typed, not-yet-made rows become Product Master rows, with stock 0", () => {
    const lines = [
      line({ sku_id: "v1", product_id: "p1", product_name: "OLD" }),
      line({ product_name: " Cotton Shirt ", brand: "ACME", pur_price: 450, sale_price: 799, mrp: 999, gst_per: 5, sheet_new: true }),
      line({ product_name: "Plain Tee", size: "M", sheet_new: true }),
    ];
    expect(lines.map(isSheetNewLine)).toEqual([false, true, true]);
    const { rows, indexes } = sheetLinesToMasterRows(lines);
    expect(indexes).toEqual([1, 2]);
    expect(rows[0]).toMatchObject({ product_name: "Cotton Shirt", brand: "ACME", pur_price: "450", sale_price: "799", mrp: "999", gst_per: "5", opening_qty: "0" });
    expect(rows[1]).toMatchObject({ product_name: "Plain Tee", size: "M", pur_price: "", mrp: "" });
  });

  it("made items go on their lines; a row that failed is listed with its line number", () => {
    const lines = [line({ sku_id: "v1" }), line({ product_name: "A", sheet_new: true }), line({ product_name: "B", sheet_new: true })];
    const { lines: out, errors } = applySheetProductResults(lines, [1, 2], [
      { index: 0, status: "created", productId: "pA", variantId: "vA", barcode: "1001" },
      { index: 1, status: "error", message: "Barcode 9 is already on another item" },
    ]);
    expect(out[1]).toMatchObject({ product_id: "pA", sku_id: "vA", barcode: "1001", size: "None", sheet_new: false });
    expect(out[2]).toMatchObject({ sku_id: "", sheet_new: true });
    expect(errors).toEqual(["Row 3: Barcode 9 is already on another item"]);
  });

  it("a picked suggestion fills the line from the item and its product", () => {
    expect(
      sheetLineFromVariant({
        id: "v9", size: "L", color: null, barcode: "555", pur_price: 400, sale_price: 699, mrp: 899, product_id: "p9",
        products: { product_name: "DENIM", brand: "LEE", category: "JEANS", color: "BLUE", hsn_code: "6203", gst_per: 12, purchase_gst_percent: 5, uom: "PCS" },
      }),
    ).toMatchObject({ product_id: "p9", sku_id: "v9", product_name: "DENIM", size: "L", color: "BLUE", gst_per: 5, hsn_code: "6203", sheet_new: false });
  });

  it("pre-selects a suggestion only for an exact name", () => {
    expect(sheetDefaultSuggestion("denim", ["DENIM", "DENIM SHIRT"])).toBe(0);
    expect(sheetDefaultSuggestion("den", ["DENIM"])).toBe(-1);
    expect(sheetDefaultSuggestion("", ["DENIM"])).toBe(-1);
  });

  it("shows each name once in the suggestions", () => {
    const v = (id: string, name: string, size = "None", color = "") => ({ id, size, color, products: { product_name: name } });
    const groups = sheetGroupSuggestions([
      v("a", "KIDZELLO 1788(12-30)"),
      v("b", "KIDZELLO 1788(12-30)"),
      v("c", "KIDZELLO 1788", "None", "RED"),
      v("d", "kidzello  1788", "None", "RED"),
      v("e", "SHIRT", "M"),
      v("f", "SHIRT", "L"),
      v("g", "SHIRT", "M"),
    ]);
    expect(groups.map((g) => [g.item.id, g.options.map((o) => o.id)])).toEqual([
      ["a", ["a"]],
      ["c", ["c"]],
      ["e", ["e", "f"]],
    ]);
    expect(sheetSuggestionOptionsLabel(groups[2].options)).toBe("2 sizes: M, L");
    expect(sheetSuggestionOptionsLabel(groups[0].options)).toBe("");
  });

  it("a row needs a name and a qty", () => {
    expect(sheetLineProblems([line({ product_name: "A", qty: 2 }), line({ product_name: "B", qty: 0 }), line({ product_name: " ", qty: 1 })])).toEqual([
      "Row 2: qty is missing",
      "Row 3: product name is missing",
    ]);
  });

  it("a new item also needs Pur rate and HSN; MRP may be 0 but not below Pur rate", () => {
    const fresh = (p: Partial<SheetLine>) => line({ product_name: "N", sheet_new: true, ...p });
    expect(sheetLineProblems([fresh({ qty: 0, pur_price: 0, hsn_code: "" })])).toEqual([
      "Row 1: qty is missing, pur rate is missing, HSN is missing",
    ]);
    expect(sheetLineProblems([fresh({ pur_price: 100, hsn_code: "6203", mrp: 0 })])).toEqual([]);
    expect(sheetLineProblems([fresh({ pur_price: 100, hsn_code: "6203", mrp: 90 })])).toEqual([
      "Row 1: MRP 90 is less than pur rate 100",
    ]);
    expect(sheetLineProblems([fresh({ pur_price: 100, hsn_code: "6203", mrp: 100 })])).toEqual([]);
    // Shop with HSN turned off: not asked.
    expect(sheetLineProblems([fresh({ pur_price: 100 })], { requireHsn: false })).toEqual([]);
    // An item already in Product Master: name + qty, and the MRP check.
    expect(sheetLineProblems([line({ product_name: "E", sku_id: "s1", pur_price: 0 })])).toEqual([]);
    expect(sheetLineProblems([line({ product_name: "E", sku_id: "s1", pur_price: 50, mrp: 40 })])).toEqual([
      "Row 1: MRP 40 is less than pur rate 50",
    ]);
  });
});

describe("Sale Disc % in the sheet (MRP → Sale Disc % → Sale rate)", () => {
  it("MRP less the % is the Sale rate, whole rupees like Add Product", () => {
    expect(sheetSaleFromMrp(1000, "10")).toBe(900);
    expect(sheetSaleFromMrp(999, "12.5")).toBe(874);
    expect(sheetSaleFromMrp(1000, "")).toBe(1000);
    expect(sheetSaleFromMrp(1000, "150")).toBe(0);
  });
  it("no MRP: the Sale rate is left alone", () => {
    expect(sheetSaleFromMrp(0, "10")).toBeNull();
    expect(sheetSaleFromMrp(undefined, "10")).toBeNull();
  });
  it("shows the % typed, else what the Sale rate gives off MRP", () => {
    expect(sheetSaleDiscShown({ mrp: 1000, sale_price: 900 }, "10.")).toBe("10.");
    expect(sheetSaleDiscShown({ mrp: 999, sale_price: 699 })).toBe("30.03");
    expect(sheetSaleDiscShown({ mrp: 1000, sale_price: 1000 })).toBe("");
    expect(sheetSaleDiscShown({ mrp: 0, sale_price: 500 })).toBe("");
  });
});
