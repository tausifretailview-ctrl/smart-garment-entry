import { describe, expect, it } from "vitest";
import { openCartHasUnsavedItems } from "./posOpenCartGuard";

const line = (variantId: string, quantity = 1) => ({ variantId, quantity });

describe("openCartHasUnsavedItems", () => {
  it("empty cart is never unsaved", () => {
    expect(openCartHasUnsavedItems({ items: [], currentSaleId: null, isHeldSale: false, originalItemsForEdit: [] })).toBe(false);
  });
  it("new bill with items is unsaved", () => {
    expect(openCartHasUnsavedItems({ items: [line("a")], currentSaleId: null, isHeldSale: false, originalItemsForEdit: [] })).toBe(true);
  });
  it("resumed held bill with items is unsaved", () => {
    expect(openCartHasUnsavedItems({ items: [line("a")], currentSaleId: "s1", isHeldSale: true, originalItemsForEdit: [] })).toBe(true);
  });
  it("viewing a saved bill unchanged is not unsaved", () => {
    expect(
      openCartHasUnsavedItems({ items: [line("a"), line("b", 2)], currentSaleId: "s1", isHeldSale: false, originalItemsForEdit: [line("a"), line("b", 2)] }),
    ).toBe(false);
  });
  it("saved bill with an added item or changed qty is unsaved", () => {
    const orig = [line("a")];
    expect(openCartHasUnsavedItems({ items: [line("a"), line("b")], currentSaleId: "s1", isHeldSale: false, originalItemsForEdit: orig })).toBe(true);
    expect(openCartHasUnsavedItems({ items: [line("a", 3)], currentSaleId: "s1", isHeldSale: false, originalItemsForEdit: orig })).toBe(true);
  });
});

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

describe("POS Previous / Next / Last ask before replacing an unsaved cart", () => {
  const pos = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../pages/POSSales.tsx"), "utf8");
  for (const name of ["handlePreviousInvoice", "handleNextInvoice", "handleLastInvoice"]) {
    it(`${name} checks the open cart before loading another bill`, () => {
      const start = pos.indexOf(`const ${name} = async`);
      const fn = pos.slice(start, pos.indexOf("await loadSaleForEdit(", start));
      expect(fn).toContain("leaveOpenCartGuardRef.current(");
    });
  }
});
