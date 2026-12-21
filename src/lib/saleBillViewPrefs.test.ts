import { describe, expect, it } from "vitest";
import {
  DEFAULT_SALE_BILL_VIEW_PREFS,
  applySaleBillViewPrefs,
  isSaleBillColOn,
  orderSaleBillLines,
  setSaleBillColOn,
  parseSaleBillViewPrefs,
  readSaleMarginColumnsSetting,
  saleMarginDefaultOnCols,
} from "./saleBillViewPrefs";

const allowed = { stock: true, size: true, barcode: true, color: true, hsn: false, box: false, mrp: true, disc_percent: true, disc_amount: false, gst: true, margin: true, mrp_margin: true };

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
    expect(applySaleBillViewPrefs(allowed, DEFAULT_SALE_BILL_VIEW_PREFS)).toEqual({ ...allowed, margin: false, mrp_margin: false });
  });

  it("Margin stays off until the user ticks it, and only where purchase cost may be seen", () => {
    expect(isSaleBillColOn(DEFAULT_SALE_BILL_VIEW_PREFS, "margin")).toBe(false);
    const on = setSaleBillColOn(DEFAULT_SALE_BILL_VIEW_PREFS, "margin", true);
    expect(on).toEqual({ hidden: [], shown: ["margin"], newestFirst: true });
    expect(applySaleBillViewPrefs(allowed, on).margin).toBe(true);
    expect(applySaleBillViewPrefs({ ...allowed, margin: false }, on).margin).toBe(false);
    expect(parseSaleBillViewPrefs(JSON.stringify(on))).toEqual(on);
    // An old saved choice (no "shown") keeps Margin off, even with "margin" in hidden.
    const old = parseSaleBillViewPrefs(JSON.stringify({ hidden: ["margin", "size"] }));
    expect(isSaleBillColOn(old, "margin")).toBe(false);
    expect(setSaleBillColOn(on, "margin", false).shown).toEqual([]);
    expect(setSaleBillColOn(DEFAULT_SALE_BILL_VIEW_PREFS, "size", false).hidden).toEqual(["size"]);
  });

  it("Settings → Sale margin columns: on by default for the shop, a user may still hide them", () => {
    expect(readSaleMarginColumnsSetting(undefined)).toBe("off");
    expect(readSaleMarginColumnsSetting({ sale_margin_columns: "junk" })).toBe("off");
    expect(readSaleMarginColumnsSetting({ sale_margin_columns: "both" })).toBe("both");
    expect([...saleMarginDefaultOnCols("off")]).toEqual([]);
    expect([...saleMarginDefaultOnCols("mrp")]).toEqual(["mrp_margin"]);
    expect([...saleMarginDefaultOnCols("purchase")]).toEqual(["margin"]);

    const both = saleMarginDefaultOnCols("both");
    const view = applySaleBillViewPrefs(allowed, DEFAULT_SALE_BILL_VIEW_PREFS, both);
    expect(view.margin).toBe(true);
    expect(view.mrp_margin).toBe(true);
    // Still only where User Rights allow (purchase cost).
    expect(applySaleBillViewPrefs({ ...allowed, margin: false }, DEFAULT_SALE_BILL_VIEW_PREFS, both).margin).toBe(false);
    // Unticked by this user: stays off while the setting is on.
    const off = setSaleBillColOn(DEFAULT_SALE_BILL_VIEW_PREFS, "mrp_margin", false, both);
    expect(off.hidden).toEqual(["mrp_margin"]);
    expect(parseSaleBillViewPrefs(JSON.stringify(off)).hidden).toEqual(["mrp_margin"]);
    expect(applySaleBillViewPrefs(allowed, off, both).mrp_margin).toBe(false);
    expect(isSaleBillColOn(off, "mrp_margin", both)).toBe(false);
  });

  it("newest on top (as before) or in the order added", () => {
    expect(orderSaleBillLines(["a", "b", "c"], true)).toEqual(["c", "b", "a"]);
    expect(orderSaleBillLines(["a", "b", "c"], false)).toEqual(["a", "b", "c"]);
  });
});
