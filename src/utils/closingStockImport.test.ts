import { describe, expect, it } from "vitest";
import { buildClosingStockPreview, pickClosingStockColumns, type ClosingStockVariant } from "./closingStockImport";

const lookup = (list: ClosingStockVariant[]) => new Map(list.map((v) => [v.barcode, v]));
const shirtM: ClosingStockVariant = { variant_id: "v1", barcode: "1001", product_name: "Shirt", size: "M", current_qty: 4 };
const shirtL: ClosingStockVariant = { variant_id: "v2", barcode: "1002", product_name: "Shirt", size: "L", current_qty: 7 };

describe("Product Dashboard → Import Stock", () => {
  it("prefers the template's New Stock Qty over Current Stock Qty", () => {
    expect(pickClosingStockColumns(["Barcode", "Current Stock Qty", "New Stock Qty"])).toEqual({
      barcode: "Barcode",
      qty: "New Stock Qty",
    });
  });

  it("accepts a shop's own file with Bar Code / Stock headers", () => {
    expect(pickClosingStockColumns(["Bar Code", "Item", "Stock"])).toEqual({ barcode: "Bar Code", qty: "Stock" });
  });

  it("keeps changed rows, adds up a barcode on two rows and counts unknown barcodes", () => {
    const { preview, notFound } = buildClosingStockPreview(
      [
        { "Bar Code": "1001", Stock: 3 },
        { "Bar Code": "1001", Stock: "2" },
        { "Bar Code": "1002", Stock: 7 },
        { "Bar Code": "5555", Stock: 1 },
        { "Bar Code": "1002", Stock: "" },
      ],
      lookup([shirtM, shirtL]),
    );
    expect(preview).toEqual([{ ...shirtM, new_qty: 5 }]);
    expect(notFound).toBe(1);
  });

  it("reports missing columns instead of silently doing nothing", () => {
    const r = buildClosingStockPreview([{ Item: "Shirt", Pieces: 3 }], lookup([shirtM]));
    expect(r.barcodeColumn).toBeNull();
    expect(r.preview).toEqual([]);
  });
});
