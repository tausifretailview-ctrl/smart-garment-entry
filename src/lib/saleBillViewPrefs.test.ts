import { describe, expect, it } from "vitest";
import {
  DEFAULT_SALE_BILL_VIEW_PREFS,
  applySaleBillViewPrefs,
  orderSaleBillLines,
  parseSaleBillViewPrefs,
} from "./saleBillViewPrefs";

const allowed = { stock: true, size: true, barcode: true, color: true, hsn: false, box: false, mrp: true, disc_percent: true, disc_amount: false, gst: true };

describe("Sale Bill columns and line order (per user)", () => {
  it("reads saved choices, ignoring anything unknown", () => {
    expect(parseSaleBillViewPrefs(null)).toEqual(DEFAULT_SALE_BILL_VIEW_PREFS);
    expect(parseSaleBillViewPrefs("not json")).toEqual(DEFAULT_SALE_BILL_VIEW_PREFS);
    expect(parseSaleBillViewPrefs(JSON.stringify({ hidden: ["barcode", "size", "size", "qty", 7], newestFirst: false }))).toEqual({
      hidden: ["barcode", "size"],
      newestFirst: false,
    });
    expect(parseSaleBillViewPrefs(JSON.stringify({ hidden: "x" })).newestFirst).toBe(true);
  });

  it("hides only what the user chose, and never shows a column User Rights switched off", () => {
    const shown = applySaleBillViewPrefs(allowed, { hidden: ["barcode", "size", "hsn"], newestFirst: true });
    expect(shown).toMatchObject({ barcode: false, size: false, stock: true, hsn: false, mrp: true });
    expect(applySaleBillViewPrefs(allowed, DEFAULT_SALE_BILL_VIEW_PREFS)).toEqual(allowed);
  });

  it("newest on top (as before) or in the order added", () => {
    expect(orderSaleBillLines(["a", "b", "c"], true)).toEqual(["c", "b", "a"]);
    expect(orderSaleBillLines(["a", "b", "c"], false)).toEqual(["a", "b", "c"]);
  });
});
