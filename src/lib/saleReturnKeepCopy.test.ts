// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSaleReturnKeepCopy,
  readSaleReturnKeepCopy,
  saleReturnKeepKey,
  writeSaleReturnKeepCopy,
  type SaleReturnKeepCopy,
} from "./saleReturnKeepCopy";

const base: SaleReturnKeepCopy = {
  savedAt: 1,
  keptOnDay: "2026-12-21",
  customer: null,
  returnDate: "2026-12-21",
  originalSaleNumber: "",
  notes: "",
  taxType: "inclusive",
  returnItems: [],
  originalSaleId: "",
  linkedSaleFlatDiscount: 0,
  linkedSaleRoundOff: 0,
  saleItems: [],
  saleLoaded: false,
  selectedSaleItemIds: [],
};

describe("saleReturnKeepCopy", () => {
  beforeEach(() => sessionStorage.clear());

  it("keeps a return with lines and reads it back", () => {
    writeSaleReturnKeepCopy("org1", {
      ...base,
      customer: { id: "c1", customer_name: "RAM", phone: null },
      returnItems: [{ variantId: "v1", quantity: 2 }],
    });
    const kept = readSaleReturnKeepCopy("org1");
    expect(kept?.customer?.customer_name).toBe("RAM");
    expect(kept?.returnItems).toHaveLength(1);
    expect(readSaleReturnKeepCopy("org2")).toBeNull();
  });

  it("does not keep an empty screen, and removes an old copy", () => {
    writeSaleReturnKeepCopy("org1", { ...base, notes: "x" });
    expect(sessionStorage.getItem(saleReturnKeepKey("org1"))).not.toBeNull();
    writeSaleReturnKeepCopy("org1", base);
    expect(sessionStorage.getItem(saleReturnKeepKey("org1"))).toBeNull();
  });

  it("clears after save or cancel, and ignores broken data", () => {
    writeSaleReturnKeepCopy("org1", { ...base, originalSaleNumber: "INV/1" });
    clearSaleReturnKeepCopy("org1");
    expect(readSaleReturnKeepCopy("org1")).toBeNull();
    sessionStorage.setItem(saleReturnKeepKey("org1"), "{bad");
    expect(readSaleReturnKeepCopy("org1")).toBeNull();
  });
});
