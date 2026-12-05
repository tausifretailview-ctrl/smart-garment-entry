import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankProductDetailsFromRow, importProductNameKey } from "./purchaseImportProductReuse";

describe("importProductNameKey", () => {
  it("compares names as the one-name-per-shop rule does (trimmed, any case)", () => {
    expect(importProductNameKey("  Divide ")).toBe("divide");
    expect(importProductNameKey("DIVIDE")).toBe(importProductNameKey("divide"));
    expect(importProductNameKey(null)).toBe("");
  });
});

describe("blankProductDetailsFromRow", () => {
  it("fills only what the master is missing", () => {
    const master = { brand: "CAMPUS", category: null, style: "", hsn_code: undefined };
    const row = { brand: "CAMPUS", category: "GENTS SPORTS SHOES", style: " GENTS ", hsn_code: "6404" };
    expect(blankProductDetailsFromRow(master, row)).toEqual({
      category: "GENTS SPORTS SHOES",
      style: "GENTS",
      hsn_code: "6404",
    });
  });

  it("never changes a detail the master already has, and ignores blanks in the file", () => {
    const master = { brand: "CAMPUS", category: "SHOES", style: "GENTS", hsn_code: "6404" };
    expect(blankProductDetailsFromRow(master, { brand: "OTHER", category: "", style: "LADIES", hsn_code: "6402" })).toEqual({});
    expect(blankProductDetailsFromRow({ category: null }, { category: "   " })).toEqual({});
  });
});

describe("Purchase Excel import uses one master per product name", () => {
  const src = readFileSync(resolve(__dirname, "../pages/PurchaseEntry.tsx"), "utf8");
  it("a name already in the catalog or earlier in the file is not created again", () => {
    expect(src).toContain("const catalogId = nameKey ? catalogIdByNameKey.get(nameKey) : undefined;");
    expect(src).toContain("sameNameNewKeys.push([key, firstKey]);");
  });
  it("fills the master's missing details from the file", () => {
    expect(src).toContain("blankProductDetailsFromRow({ ...master, ...patchById.get(id) }, row)");
  });
});
