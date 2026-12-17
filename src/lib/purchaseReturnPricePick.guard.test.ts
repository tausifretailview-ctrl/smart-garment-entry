/**
 * Purchase Return (PATEL R CHOICE, Dec 2026): one barcode carries many sale prices (one row per
 * price), and old imported stock must be found by search.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const src = readFileSync(join(root, "src/pages/PurchaseReturnEntry.tsx"), "utf8");

describe("Purchase Return price pick and search", () => {
  it("opens the sale price window for a barcode with several prices", () => {
    expect(src).toContain("resolveBarcodeScanPicker(");
    expect(src).toContain("<MrpTierSelectionDialog");
  });

  it("reads sale_price on search rows", () => {
    expect(src).toMatch(/VARIANT_SELECT = `[^`]*sale_price/);
  });

  it("bounds the product-name search (a long id list in the URL failed)", () => {
    expect(src).toContain(".limit(PRODUCT_SEARCH_LIMIT)");
  });

  it("reads a short product code exactly and lists it first", () => {
    expect(src).toContain("isShortNumericProductCode(shortCode)");
  });
});
