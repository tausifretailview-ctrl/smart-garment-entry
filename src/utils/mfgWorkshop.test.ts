import { describe, expect, it } from "vitest";
import {
  cleanQtyLines,
  cleanWorkshopInput,
  isRollSize,
  suggestFabricUsed,
  summariseWorkshopStock,
  workshopCostPerPiece,
  workshopFabricLabel,
  workshopGrandTotals,
  type WorkshopStockRow,
} from "@/utils/mfgWorkshop";

const row = (over: Partial<WorkshopStockRow>): WorkshopStockRow => ({
  workshop_id: "w1", variant_id: null, product_id: null, product_name: null, color: null, size: null, barcode: null,
  issued: 0, used: 0, returned: 0, wasted: 0, balance: 0, balance_value: 0, ready: 0, ready_value: 0, job_amount: 0, last_date: null,
  ...over,
});

describe("workshop stock summary", () => {
  // 70 m issued (30 m loose navy at ₹120, one 40 m roll at ₹100); 20 pieces came back using
  // 25 m navy + 10 m of the roll; 5 m of the roll returned; 2 m navy wasted.
  const rows = [
    row({ issued: 70, used: 35, returned: 5, wasted: 2, balance: 28, balance_value: 2860, ready: 20, ready_value: 5000, job_amount: 1000, last_date: "2026-12-16" }),
    row({ variant_id: "navy", product_id: "p-fab", product_name: "Cambric", color: "Navy", size: "MTR", barcode: "F1", issued: 30, used: 25, wasted: 2, balance: 3, balance_value: 360 }),
    row({ variant_id: "roll", product_id: "p-fab", product_name: "Cambric", color: "Teal", size: "40", barcode: "R40", issued: 40, used: 10, returned: 5, balance: 25, balance_value: 2500 }),
    row({ workshop_id: "w2", issued: 12, used: 12, ready: 9, ready_value: 900 }),
  ];

  it("keeps the workshop totals and lists the fabric it still holds", () => {
    const s = summariseWorkshopStock(rows).get("w1")!;
    expect(s).toMatchObject({ issued: 70, used: 35, returned: 5, wasted: 2, balance: 28, balanceValue: 2860, ready: 20, jobAmount: 1000, lastDate: "2026-12-16" });
    expect(s.fabrics.map((f) => [f.label, f.balance, f.rate])).toEqual([
      ["Cambric · Navy", 3, 120],
      ["Cambric · Teal · 40 m roll", 25, 100],
    ]);
  });

  it("remaining = issued − used − returned − wasted for every fabric line", () => {
    for (const f of summariseWorkshopStock(rows).get("w1")!.fabrics) {
      expect(f.balance).toBeCloseTo(f.issued - f.used - f.returned - f.wasted, 3);
    }
  });

  it("a workshop that gave everything back holds no fabric", () => {
    const s = summariseWorkshopStock(rows).get("w2")!;
    expect(s.balance).toBe(0);
    expect(s.fabrics).toEqual([]);
  });

  it("drops a fabric line with nothing left and reads numbers sent as text", () => {
    const s = summariseWorkshopStock([
      row({ issued: "30" as unknown as number, balance: "0" as unknown as number }),
      row({ variant_id: "navy", product_name: "Cambric", issued: 30, used: 30, balance: 0 }),
    ]).get("w1")!;
    expect(s.issued).toBe(30);
    expect(s.fabrics).toEqual([]);
  });

  it("adds up all workshops for the totals strip", () => {
    expect(workshopGrandTotals(summariseWorkshopStock(rows).values())).toEqual({
      balance: 28, balanceValue: 2860, issued: 82, ready: 29, jobAmount: 1000, workshopsHolding: 1,
    });
  });

  it("has nothing to show before the first entry", () => {
    expect(summariseWorkshopStock([]).size).toBe(0);
    expect(workshopGrandTotals([])).toMatchObject({ balance: 0, issued: 0, ready: 0, workshopsHolding: 0 });
  });
});

describe("fabric names", () => {
  it("a numeric size is a roll length, anything else is loose fabric", () => {
    expect(isRollSize("40")).toBe(true);
    expect(isRollSize(" 37.5 ")).toBe(true);
    expect(isRollSize("MTR")).toBe(false);
    expect(isRollSize(null)).toBe(false);
    expect(workshopFabricLabel({ product_name: "Rayon", color: "Maroon", size: "37.5" })).toBe("Rayon · Maroon · 37.5 m roll");
    expect(workshopFabricLabel({ product_name: "Rayon", color: null, size: "MTR" })).toBe("Rayon");
  });
});

describe("cost of a ready piece", () => {
  it("is the fabric used per piece plus the job rate", () => {
    // 25 m at ₹120 + 10 m at ₹100 = ₹4,000 over 20 pieces = ₹200, + ₹50 job = ₹250
    expect(workshopCostPerPiece([{ meters: 25, rate: 120 }, { meters: 10, rate: 100 }], 20, 50)).toBe(250);
  });
  it("is only the job rate when no fabric used is entered, and 0 without pieces", () => {
    expect(workshopCostPerPiece([], 10, 45)).toBe(45);
    expect(workshopCostPerPiece([{ meters: 5, rate: 100 }], 0, 45)).toBe(0);
  });
});

describe("fabric used suggested from the design card", () => {
  it("is metres per piece × pieces", () => {
    expect(suggestFabricUsed(0.375, 80, 100)).toBe(30);
  });
  it("is never more than the workshop holds", () => {
    expect(suggestFabricUsed(1.5, 40, 28)).toBe(28);
    expect(suggestFabricUsed(1.5, 40, 0)).toBe(0);
  });
});

describe("workshop form", () => {
  it("needs a name", () => {
    expect(cleanWorkshopInput({ name: "   " })).toEqual({ ok: false, error: "Enter the workshop name" });
  });
  it("trims the fields and keeps empty ones as nothing", () => {
    const r = cleanWorkshopInput({ name: "  Shree   Fashion Works ", phone: " 98000 00001 ", gstin: "27abcde1234f1z5", contact_person: "", notes: " rate 60 " });
    expect(r).toEqual({
      ok: true,
      value: { name: "Shree Fashion Works", contact_person: null, phone: "98000 00001", address: null, gstin: "27ABCDE1234F1Z5", notes: "rate 60", active: true },
    });
  });
  it("refuses a phone or GSTIN that cannot be right", () => {
    expect(cleanWorkshopInput({ name: "A", phone: "12" })).toMatchObject({ ok: false, error: "Phone number looks wrong" });
    expect(cleanWorkshopInput({ name: "A", gstin: "27ABC" })).toMatchObject({ ok: false, error: "GSTIN must be 15 letters and numbers" });
  });
  it("keeps a workshop marked not active", () => {
    const r = cleanWorkshopInput({ name: "A", active: false });
    expect(r.ok && r.value.active).toBe(false);
  });
});

describe("lines sent to the database", () => {
  it("drops empty, zero and unpicked lines and adds up a fabric picked twice", () => {
    expect(
      cleanQtyLines(
        [
          { variantId: "a", value: "12.5" },
          { variantId: "", value: "9" },
          { variantId: "b", value: "0" },
          { variantId: "c", value: "abc" },
          { variantId: "a", value: 2.5 },
        ],
        "meters",
      ),
    ).toEqual([{ variant_id: "a", meters: 15 }]);
  });
  it("names the number as asked", () => {
    expect(cleanQtyLines([{ variantId: "v", value: "8" }], "qty")).toEqual([{ variant_id: "v", qty: 8 }]);
  });
});
