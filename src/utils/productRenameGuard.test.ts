import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { productRenameNeedsConfirm, productRenameWarningText } from "./productRenameGuard";

describe("product rename guard", () => {
  it("asks when the product has stock or purchase lines", () => {
    expect(productRenameNeedsConfirm({ barcodes: 18, stock: 280, purchaseLines: 18 })).toBe(true);
    expect(productRenameNeedsConfirm({ barcodes: 1, stock: 0, purchaseLines: 2 })).toBe(true);
    expect(productRenameNeedsConfirm({ barcodes: 1, stock: 0, purchaseLines: 0 })).toBe(false);
  });

  it("names both products and points to Add New Product", () => {
    const text = productRenameWarningText("S .P PREMIUM", "CHOUDHARY C T C", {
      barcodes: 18,
      stock: 280,
      purchaseLines: 18,
    });
    expect(text).toContain('Rename "S .P PREMIUM" to "CHOUDHARY C T C"?');
    expect(text).toContain("18 barcodes, 280 in stock, 18 purchase lines");
    expect(text).toContain("Add New Product");
  });
});
