import { describe, expect, it } from "vitest";
import {
  DEFAULT_SALE_BILL_VIEW_PREFS,
  applySaleBillViewPrefs,
  isSaleBillColOn,
  orderSaleBillLines,
  setSaleBillColOn,
  parseSaleBillViewPrefs,
} from "./saleBillViewPrefs";

const allowed = { stock: true, size: true, barcode: true, color: true, hsn: false, box: false, mrp: true, disc_percent: true, disc_amount: false, gst: true, margin: true };

describe("Sale Bill columns and line order (per user)", () => {
  it("reads saved choices, ignoring anything unknown", () => {
    expect(parseSaleBillViewPrefs(null)).toEqual(DEFAULT_SALE_BILL_VIEW_PREFS);
    expect(parseSaleBillViewPrefs("not json")).toEqual(DEFAULT_SALE_BILL_VIEW_PREFS);
    expect(parseSaleBillViewPrefs(JSON.stringify({ hidden: ["barcode", "size", "size", "qty", 7], newestFirst: false }))).toEqual({
      hidden: ["barcode", "size"],
      shown: [],
      newestFirst: false,
    });
    expect(parseSaleBillViewPrefs(JSON.stringify({ hidden: "x" })).newestFirst).toBe(true);
  });

  it("hides only what the user chose, and never shows a column User Rights switched off", () => {
    const shown = applySaleBillViewPrefs(allowed, { hidden: ["barcode", "size", "hsn"], shown: [], newestFirst: true });
    expect(shown).toMatchObject({ barcode: false, size: false, stock: true, hsn: false, mrp: true });
    expect(applySaleBillViewPrefs(allowed, DEFAULT_SALE_BILL_VIEW_PREFS)).toEqual({ ...allowed, margin: false });
  });

  it("Margin stays off until the user ticks it, and only where purchase cost may be seen", () => {
    expect(isSaleBillColOn(DEFAULT_SALE_BILL_VIEW_PREFS, "margin")).toBe(false);
    const on = setSaleBillColOn(DEFAULT_SALE_BILL_VIEW_PREFS, "margin", true);
    expect(on).toEqual({ hidden: [], shown: ["margin"], newestFirst: true });
    expect(applySaleBillViewPrefs(allowed, on).margin).toBe(true);
    expect(applySaleBillViewPrefs({ ...allowed, margin: false }, on).margin).toBe(false);
    expect(parseSaleBillViewPrefs(JSON.stringify(on))).toEqual(on);
    // An old saved choice (no "shown") keeps Margin off; "margin" in hidden is ignored.
    expect(parseSaleBillViewPrefs(JSON.stringify({ hidden: ["margin", "size"] }))).toEqual({ hidden: ["size"], shown: [], newestFirst: true });
    expect(setSaleBillColOn(on, "margin", false).shown).toEqual([]);
    expect(setSaleBillColOn(DEFAULT_SALE_BILL_VIEW_PREFS, "size", false).hidden).toEqual(["size"]);
  });

  it("newest on top (as before) or in the order added", () => {
    expect(orderSaleBillLines(["a", "b", "c"], true)).toEqual(["c", "b", "a"]);
    expect(orderSaleBillLines(["a", "b", "c"], false)).toEqual(["a", "b", "c"]);
  });
});
