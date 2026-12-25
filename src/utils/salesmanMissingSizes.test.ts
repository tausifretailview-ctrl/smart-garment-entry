import { describe, expect, it } from "vitest";
import { missingSizeCells } from "./salesmanOrderSizeGrid";
import type { MergedSizeGridVariant } from "./mergeSizeColorVariantsForGrid";

const cell = (id: string, product_id: string, color: string, size: string, sale_price: number, mrp: number, size_group_id: string | null = null): MergedSizeGridVariant => ({
  id, product_id, color, size, sale_price, mrp, stock_qty: 1, variant_ids: [id], size_group_id,
});

describe("Field Sales sizes never imported", () => {
  it("gives a colour the sizes its other colours have when there is no size group (1154)", () => {
    const cells = [
      cell("b6", "black3495", "BLACK", "6", 1800, 3495),
      cell("b8", "black3495", "BLACK", "8", 1800, 3495),
      cell("b7", "black3295", "BLACK", "7", 1700, 3295),
      ...["6", "7", "8", "9", "10"].map((s) => cell(`r${s}`, "brown3695", "BROWN", s, 1900, 3695)),
    ];
    const missing = missingSizeCells(cells, { brandOf: () => "RED CHIEF" });
    expect(missing.map((m) => `${m.color} ${m.size}`)).toEqual(["BLACK 9", "BLACK 10"]);
    // Main price lot of BLACK (2 sizes at 3495), no stock, no barcode, booked as a custom size.
    expect(missing[0]).toMatchObject({ product_id: "black3495", mrp: 3495, sale_price: 1800, stock_qty: 0, barcode: null, isCustomSize: true, missingSize: true });
  });

  it("fills a colour from its size group, and never mixes brands or size groups", () => {
    const groups: Record<string, string[]> = { "2X5": ["2", "3", "4", "5"], "11X1": ["11", "12", "13", "1"], "5X10": ["5", "6", "7", "8", "9", "10"] };
    const brand: Record<string, string> = { gd: "G&D", w1: "WELCOME", w2: "WELCOME" };
    const cells = [
      ...["5", "6", "7", "8", "9", "10"].map((s) => cell(`g${s}`, "gd", "GREY", s, 250, 399, "5X10")),
      cell("n4", "w2", "NAVY", "4", 450, 699, "2X5"),
      cell("k11", "w1", "BLACK", "11", 420, 649, "11X1"),
      cell("k2", "w2", "BLACK", "2", 450, 699, "2X5"),
      cell("k3", "w2", "BLACK", "3", 450, 699, "2X5"),
      cell("k5", "w2", "BLACK", "5", 450, 699, "2X5"),
    ];
    const missing = missingSizeCells(cells, { groupSizes: (id) => groups[id], brandOf: (id) => brand[id] });
    const text = missing.map((m) => `${m.color} ${m.size_group_id} ${m.size}`);
    expect([...text].sort()).toEqual(["BLACK 11X1 1", "BLACK 11X1 12", "BLACK 11X1 13", "BLACK 2X5 4", "NAVY 2X5 2", "NAVY 2X5 3", "NAVY 2X5 5"]);
    expect(text.some((t) => t.startsWith("GREY"))).toBe(false);
  });

  it("adds nothing when every colour has every size", () => {
    const cells = [cell("a", "p", "RED", "6", 100, 200), cell("b", "p", "BLUE", "6", 100, 200)];
    expect(missingSizeCells(cells)).toEqual([]);
  });
  it("offers only the size group's sizes, never a stray 5 or None from another colour (PACER 6-11)", () => {
    const groups: Record<string, string[]> = { g611: ["6", "7", "8", "9", "10", "11"] };
    const cells = [
      ...["6", "7", "8", "9", "10"].map((s) => cell(`b${s}`, "p1", "BLK/GREY", s, 900, 1499, "g611")),
      cell("w5", "p2", "WHITE", "5", 900, 1499, "g611"),
      cell("wn", "p2", "WHITE", "None", 900, 1499, "g611"),
      cell("w6", "p2", "WHITE", "6", 900, 1499, "g611"),
    ];
    const missing = missingSizeCells(cells, { groupSizes: (id) => groups[id], brandOf: () => "PACER" });
    const text = missing.map((m) => `${m.color} ${m.size}`);
    expect(text.filter((t) => t.startsWith("BLK/GREY"))).toEqual(["BLK/GREY 11"]);
    expect(text.some((t) => t.endsWith(" 5") || t.endsWith("None"))).toBe(false);
  });

  it("never offers a None size from another colour when there is no size group", () => {
    const cells = [cell("a", "p", "RED", "6", 100, 200), cell("b", "p", "BLUE", "6", 100, 200), cell("c", "p", "BLUE", "None", 100, 200)];
    expect(missingSizeCells(cells)).toEqual([]);
  });
});
