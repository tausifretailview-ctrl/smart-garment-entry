import { describe, expect, it } from "vitest";
import {
  findVariantForRow,
  indexImportVariants,
  planImportSizeGroups,
  productPatchFromRow,
  importCellNumber,
  variantPatchFromRow,
  type ExistingImportVariant,
} from "./productExcelImportUpdate";
import { autoMapFields, productEntryFields } from "./excelImportUtils";

const variant = (over: Partial<ExistingImportVariant> = {}): ExistingImportVariant => ({
  id: "v1",
  product_id: "p1",
  size: "M",
  barcode: "1001",
  stock_qty: 5,
  pur_price: 400,
  sale_price: 800,
  mrp: 999,
  ...over,
});

describe("Excel import: Size Group column", () => {
  it("maps a 'Size Group' header to the size group, not to Size or Category", () => {
    const m = autoMapFields(["Product Name", "Size", "Size Group", "Category", "Stock"], productEntryFields);
    expect(m["Size Group"]).toBe("size_group");
    expect(m["Size"]).toBe("size");
    expect(m["Category"]).toBe("category");
    expect(m["Stock"]).toBe("opening_qty");
  });

  it("maps an MRP header to MRP, not to Sale Price", () => {
    const m = autoMapFields(["Product Name", "MRP", "Sale Price"], productEntryFields);
    expect(m["MRP"]).toBe("mrp");
    expect(m["Sale Price"]).toBe("default_sale_price");
  });

  it("matches an existing group by name (any case / spacing) and adds only the sizes it lacks", () => {
    const plans = planImportSizeGroups(
      [
        { size_group: "  shirts   s-xxl ", size: "M" },
        { size_group: "Shirts S-XXL", size: "3XL" },
        { size_group: "Shirts S-XXL", size: "3xl" },
        { size_group: "Shirts S-XXL", size: "None" },
      ],
      [{ id: "g1", group_name: "Shirts S-XXL", sizes: ["S", "M", "L", "XL", "XXL"] }],
    );
    const plan = plans.get("shirts s-xxl")!;
    expect(plan.id).toBe("g1");
    expect(plan.sizesToAdd).toEqual(["3XL"]);
  });

  it("makes a new group from the file's sizes in file order", () => {
    const plans = planImportSizeGroups(
      [
        { size_group: "Kids 2-8", size: "2" },
        { size_group: "Kids 2-8", size: "4" },
        { size_group: "", size: "M" },
      ],
      [],
    );
    expect(plans.size).toBe(1);
    expect(plans.get("kids 2-8")).toMatchObject({ id: null, name: "Kids 2-8", sizesToAdd: ["2", "4"] });
  });
});

describe("Excel import: update products already in the software", () => {
  const product = {
    id: "p1",
    product_name: "Shirt",
    category: "Shirts",
    brand: "ABC",
    hsn_code: "6205",
    gst_per: 5,
    uom: "NOS",
    default_pur_price: 400,
    default_sale_price: 800,
    size_group_id: null,
  };

  it("overwrites only filled cells that differ; a blank cell keeps the value", () => {
    const patch = productPatchFromRow(
      { category: "Formal Shirts", brand: "", hsn_code: "6205", gst_per: "12", default_sale_price: "" },
      product,
      { sizeGroupId: "g1" },
    );
    expect(patch).toEqual({
      category: "Formal Shirts",
      gst_per: 12,
      purchase_gst_percent: 12,
      sale_gst_percent: 12,
      size_group_id: "g1",
    });
  });

  it("updates a size's prices and MRP, and reads the stock cell", () => {
    const v = variant();
    expect(variantPatchFromRow({ default_pur_price: 450, default_sale_price: "800", mrp: "" }, v)).toEqual({ pur_price: 450 });
    // Stock cell: a blank cell leaves the stock; 0 is a real figure.
    expect(importCellNumber("12")).toBe(12);
    expect(importCellNumber("")).toBeNull();
    expect(importCellNumber(0)).toBe(0);
  });

  it("finds the size by barcode first, else by product and size", () => {
    const a = variant();
    const b = variant({ id: "v2", product_id: "p2", size: "L", barcode: "2002" });
    const { byBarcode, byProductSize } = indexImportVariants([a, b]);
    expect(findVariantForRow({ barcode: "2002", size: "M" }, "p1", byBarcode, byProductSize)?.id).toBe("v2");
    expect(findVariantForRow({ barcode: "", size: "m" }, "p1", byBarcode, byProductSize)?.id).toBe("v1");
    expect(findVariantForRow({ barcode: "9999", size: "XL" }, "p1", byBarcode, byProductSize)).toBeUndefined();
  });
});
