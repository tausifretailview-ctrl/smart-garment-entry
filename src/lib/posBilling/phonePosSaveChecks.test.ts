import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/OrganizationContext", () => ({ useOrganization: () => ({ currentOrganization: null }) }));
import { phonePosSaveBlock } from "./phonePosSaveChecks";

/** B17: the phone POS makes the computer POS's checks before saving a bill. */
const clear = { shortItems: [], lockedItems: [], shiftRequiredButClosed: false, discountProblem: null };

describe("phonePosSaveBlock", () => {
  it("lets a normal bill through", () => {
    expect(phonePosSaveBlock(clear)).toBeNull();
  });

  it("refuses a bill with too little stock and names the items", () => {
    const block = phonePosSaveBlock({
      ...clear,
      shortItems: [{ productName: "Shirt", size: "M", requested: 3, available: 1 }],
    });
    expect(block?.title).toBe("Not enough stock");
    expect(block?.description).toContain("Shirt (M): stock 1, bill 3");
  });

  it("refuses products held in an open stock settlement", () => {
    const block = phonePosSaveBlock({ ...clear, lockedItems: [{ productName: "Jeans", barcode: "J1" }] });
    expect(block?.title).toMatch(/stock settlement/);
    expect(block?.description).toContain("Jeans (J1)");
  });

  it("refuses when the shop needs an open counter shift and there is none", () => {
    expect(phonePosSaveBlock({ ...clear, shiftRequiredButClosed: true })?.title).toBe("Open your counter shift first");
  });

  it("refuses a discount above the cashier's limit", () => {
    const block = phonePosSaveBlock({ ...clear, discountProblem: "Discount on this bill is 30% (your limit is 10%)." });
    expect(block).toEqual({ title: "Discount above your limit", description: "Discount on this bill is 30% (your limit is 10%)." });
  });

  it("checks in the computer POS order: stock first, discount last", () => {
    const all = {
      shortItems: [{ productName: "A", size: "", requested: 2, available: 0 }],
      lockedItems: [{ productName: "B", barcode: "b" }],
      shiftRequiredButClosed: true,
      discountProblem: "too much",
    };
    expect(phonePosSaveBlock(all)?.title).toBe("Not enough stock");
    expect(phonePosSaveBlock({ ...all, shortItems: [] })?.title).toMatch(/stock settlement/);
    expect(phonePosSaveBlock({ ...all, shortItems: [], lockedItems: [] })?.title).toBe("Open your counter shift first");
  });
});

describe("MobilePosBilling save (source)", () => {
  const src = readFileSync("src/pages/mobile/MobilePosBilling.tsx", "utf8");
  it("runs the checks before saving and dates bills after Close day on the next open day", () => {
    const check = src.indexOf("const block = phonePosSaveBlock({");
    const save = src.indexOf('await saveSale(saleData, method, breakdown, "pos")');
    expect(check).toBeGreaterThan(0);
    expect(save).toBeGreaterThan(check);
    expect(src).toContain("saleDate: posDayClose.billDay ? saleDateIsoIstForDay(dateFromYmd(posDayClose.billDay)) : undefined");
    expect(src).toContain("posShiftId: posShift.shift.id");
    expect(src).toContain('organizationRole === "admin" ? null : readPosDiscountLimit(userPermissionsRow)');
  });
});
