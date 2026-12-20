import { describe, expect, it } from "vitest";
import {
  aggregateArticleStock,
  aggregateSizeWiseStock,
  articleCodeKey,
  articleSizeStockList,
  sizeStockListForGroup,
  sizeWiseStockGroupKey,
} from "./sizeWiseStockLookup";

describe("sizeWiseStockGroupKey", () => {
  it("matches Stock Report size-wise grouping (name + brand + colour + style)", () => {
    expect(sizeWiseStockGroupKey("FL487", "RLX", "T PL", "FL")).toBe(
      sizeWiseStockGroupKey("fl487", "rlx", " t pl ", "fl"),
    );
    expect(sizeWiseStockGroupKey("FL487", "RLX", "NAVY", "FL")).not.toBe(
      sizeWiseStockGroupKey("FL487", "RLX", "T PL", "FL"),
    );
  });
});

describe("aggregateSizeWiseStock", () => {
  it("sums barcodes for the same name/brand/colour/style and ignores other brands", () => {
    const byGroup = aggregateSizeWiseStock([
      { product_name: "FL487", brand: "RLX", color: "NAVY", style: "FL", size: "7", stock_qty: 3 },
      { product_name: "FL487", brand: "RLX", color: "NAVY", style: "FL", size: "07", stock_qty: 2 },
      { product_name: "FL487", brand: "OTHER", color: "NAVY", style: "FL", size: "7", stock_qty: 40 },
    ]);
    const navyRlx = sizeStockListForGroup(byGroup, "FL487", "RLX", "NAVY", "FL");
    expect(navyRlx).toEqual([{ size: "7", qty: 5 }]);
    const other = sizeStockListForGroup(byGroup, "FL487", "OTHER", "NAVY", "FL");
    expect(other).toEqual([{ size: "7", qty: 40 }]);
  });
});

describe("articleCodeKey", () => {
  it("keeps the article number so different Ortho models are not added together", () => {
    expect(articleCodeKey("Ortho-2303")).toBe("ORTHO-2303");
    expect(articleCodeKey("Ortho-71")).toBe("ORTHO-71");
    expect(articleCodeKey("ORTHO H")).toBe("ORTHO H");
  });

  it("still merges suffixed copies of the same coded article", () => {
    expect(articleCodeKey("PUL228-PUL-RLX-LD")).toBe("PUL228");
    expect(articleCodeKey("PUL228")).toBe("PUL228");
    expect(articleCodeKey("Ortho-2303-WEL")).toBe("ORTHO-2303");
  });
});

describe("aggregateArticleStock", () => {
  it("does not add other Ortho articles of the same brand and colour", () => {
    const byGroup = aggregateArticleStock([
      { product_name: "Ortho-2303", brand: "WELCOME", color: "NAVY", size: "5", stock_qty: 8 },
      { product_name: "Ortho-71", brand: "WELCOME", color: "NAVY", size: "5", stock_qty: 5 },
    ]);
    expect(articleSizeStockList(byGroup, "Ortho-2303", "WELCOME", "NAVY")).toEqual([{ size: "5", qty: 8 }]);
  });
});
