import { describe, expect, it } from "vitest";
import {
  buildStockReportFilterOptions,
  deriveStockReportFilterOptions,
  firstStaleStockReportFilter,
  type StockReportFilterSelections,
} from "./stockReportRpc";

const options = buildStockReportFilterOptions({
  rawProducts: [
    { id: "a", product_name: "1PCS", brand: "2KIDS", category: "KIDS", style: "" },
    { id: "b", product_name: "1PCS ", brand: "2Kids", category: "KIDS", style: "" },
    { id: "c", product_name: "1PCS", brand: "ZOOM", category: "KIDS", style: "" },
    { id: "d", product_name: "SHIRT", brand: "ZOOM", category: "MEN", style: "" },
  ],
  variantRows: [
    { product_id: "a", size: "8", color: "WHITE" },
    { product_id: "b", size: "9", color: "WHITE" },
    { product_id: "c", size: "8", color: "BLACK" },
    { product_id: "d", size: "40", color: "BLUE" },
  ],
  supplierPairs: [],
});

const none: StockReportFilterSelections = {
  productNameFilter: "",
  brandFilter: "all",
  categoryFilter: "all",
  departmentFilter: "all",
  sizeFilter: "all",
  colorFilter: "all",
  supplierFilter: "all",
  supplierInvoiceFilter: "all",
};

describe("Stock Report cascading filters", () => {
  it("brand then product: brand list ignores case/spaces, product stays valid", () => {
    const sel = { ...none, brandFilter: "2KIDS" };
    const d = deriveStockReportFilterOptions(options, sel);
    expect(d.productNames).toEqual(["1PCS"]);
    expect(d.sizes).toEqual(["8", "9"]);
    const sel2 = { ...sel, productNameFilter: "1PCS" };
    expect(firstStaleStockReportFilter(sel2, deriveStockReportFilterOptions(options, sel2))).toBeNull();
  });

  it("product then brand keeps the product", () => {
    const sel = { ...none, productNameFilter: "1PCS", brandFilter: "ZOOM" };
    const d = deriveStockReportFilterOptions(options, sel);
    expect(d.brands).toEqual(["2KIDS", "ZOOM"]);
    expect(firstStaleStockReportFilter(sel, d)).toBeNull();
  });

  it("brand and product that clash clear only the brand, not every filter", () => {
    const sel = { ...none, productNameFilter: "SHIRT", brandFilter: "2KIDS" };
    expect(firstStaleStockReportFilter(sel, deriveStockReportFilterOptions(options, sel))).toBe("brandFilter");
    const after = { ...sel, brandFilter: "all" };
    expect(firstStaleStockReportFilter(after, deriveStockReportFilterOptions(options, after))).toBeNull();
  });
});
