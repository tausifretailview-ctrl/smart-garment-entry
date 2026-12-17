import { describe, expect, it } from "vitest";
import {
  readSaleImportRows,
  matchSaleImportRow,
  groupVariantsByBarcode,
  groupVariantsByName,
  type SaleImportVariant,
} from "./saleBillExcelImport";
import { autoMapFields } from "./excelImportUtils";
import { saleBillImportFields } from "./saleBillExcelImport";

const v = (id: string, barcode: string, name: string, size: string, stock = 10, color = ""): SaleImportVariant => ({
  id, barcode, size, color, stock_qty: stock, active: true, products: { product_name: name },
});

describe("readSaleImportRows", () => {
  it("reads barcode rows, carries item name to size rows, skips totals and blanks", () => {
    const { rows, skipped } = readSaleImportRows([
      { barcode: "1001", qty: "12" },
      { item_name: "Cotton Shirt", size: "M", qty: 5, sale_rate: "₹ 450", discount_percent: 5 },
      { item_name: "", size: "L", qty: 6 },
      { item_name: "Total", qty: 23 },
      {},
      { barcode: "1002", qty: "" },
      { barcode: "1003", qty: 0 },
    ]);
    expect(rows.map((r) => [r.barcode || r.itemName, r.size, r.qty, r.rate, r.discountPercent])).toEqual([
      ["1001", "", 12, null, null],
      ["Cotton Shirt", "M", 5, 450, 5],
      ["Cotton Shirt", "L", 6, null, null],
    ]);
    expect(skipped).toEqual([{ rowNumber: 7, label: "1002", reason: "No quantity" }]);
  });
});

describe("matchSaleImportRow", () => {
  const list = [
    v("a", "1001", "Cotton Shirt", "M"),
    v("b", "1002", "Cotton Shirt", "L"),
    v("c", "K40", "Kurti", "Free"),
    v("d", "2001", "Jeans", "32", 0, "Blue"),
    v("e", "2002", "Jeans", "32", 5, "Black"),
  ];
  const byB = groupVariantsByBarcode(list);
  const byN = groupVariantsByName(list);
  const row = (p: Partial<Parameters<typeof matchSaleImportRow>[0]>) => ({
    rowNumber: 2, barcode: "", itemName: "", size: "", color: "", qty: 1, rate: null, mrp: null, discountPercent: null, ...p,
  });
  const id = (r: ReturnType<typeof matchSaleImportRow>) => (r.kind === "found" ? r.variant.id : r.reason);

  it("matches barcode any case", () => {
    expect(id(matchSaleImportRow(row({ barcode: "k40" }), byB, byN))).toBe("c");
  });
  it("matches name + size, single-size item without size", () => {
    expect(id(matchSaleImportRow(row({ itemName: "cotton shirt", size: "L" }), byB, byN))).toBe("b");
    expect(id(matchSaleImportRow(row({ itemName: "KURTI" }), byB, byN))).toBe("c");
  });
  it("does not guess size; uses colour", () => {
    expect(id(matchSaleImportRow(row({ itemName: "Cotton Shirt" }), byB, byN))).toMatch(/Size needed/);
    expect(id(matchSaleImportRow(row({ itemName: "Jeans", size: "32", color: "blue" }), byB, byN))).toBe("d");
    expect(id(matchSaleImportRow(row({ itemName: "Jeans", size: "32" }), byB, byN))).toBe("e");
  });
  it("reports missing barcode", () => {
    expect(id(matchSaleImportRow(row({ barcode: "999" }), byB, byN))).toBe("Barcode not found");
  });
});

describe("autoMapFields for sale import", () => {
  it("maps common order sheet headings", () => {
    const m = autoMapFields(["Item Code", "Item Name", "Size", "Qty", "Rate", "MRP", "Disc %"], saleBillImportFields);
    expect(m).toMatchObject({ "Item Code": "barcode", "Item Name": "item_name", Size: "size", Qty: "qty", Rate: "sale_rate", MRP: "mrp", "Disc %": "discount_percent" });
  });
});
