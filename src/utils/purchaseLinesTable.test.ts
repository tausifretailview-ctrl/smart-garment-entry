import { describe, expect, it } from "vitest";
import {
  nextInlineSearchIndex,
  purchaseInlineSearchRowSpans,
  purchaseLinesColumnCount,
  purchaseTotalRowSpans,
} from "./purchaseLinesTable";

const all = { showSize: true, showMrp: true, showGst: true, showDiscPercent: true };
const none = { showSize: false, showMrp: false, showGst: false, showDiscPercent: false };

describe("purchase lines table spans", () => {
  it("column count: 11 fixed plus each optional column", () => {
    expect(purchaseLinesColumnCount(all)).toBe(15);
    expect(purchaseLinesColumnCount(none)).toBe(11);
    expect(purchaseLinesColumnCount({ ...none, showMrp: true })).toBe(12);
    expect(purchaseLinesColumnCount({ ...all, showHsn: true })).toBe(16);
  });
  it("HSN column: search and total rows still span every column, QTY total stays under QTY", () => {
    for (const c of [{ ...all, showHsn: true }, { ...none, showHsn: true }]) {
      const s = purchaseInlineSearchRowSpans(c);
      expect(2 + s.search + s.rest).toBe(purchaseLinesColumnCount(c));
      const t = purchaseTotalRowSpans(c);
      expect(t.label + 2).toBe(c.showSize ? 6 : 5);
      expect(t.label + 2 + t.rest).toBe(purchaseLinesColumnCount(c));
    }
  });
  it("inline search row: tick + SR + search + rest = every column", () => {
    for (const c of [all, none, { ...all, showSize: false }, { ...none, showSize: true }]) {
      const s = purchaseInlineSearchRowSpans(c);
      expect(2 + s.search + s.rest).toBe(purchaseLinesColumnCount(c));
    }
    expect(purchaseInlineSearchRowSpans(all)).toEqual({ search: 3, rest: 10 });
    expect(purchaseInlineSearchRowSpans(none)).toEqual({ search: 2, rest: 7 });
  });
  it("total row: QTY total lands in the QTY column with or without SIZE", () => {
    // QTY is column 6 with SIZE (tick, SR, item, size, barcode, qty) and 5 without.
    for (const c of [all, none, { ...all, showSize: false }]) {
      const s = purchaseTotalRowSpans(c);
      const qtyColumn = s.label + 2; // label cells, blank barcode cell, then QTY
      expect(qtyColumn).toBe(c.showSize ? 6 : 5);
      expect(s.label + 2 + s.rest).toBe(purchaseLinesColumnCount(c));
    }
  });
});

describe("nextInlineSearchIndex", () => {
  it("moves and wraps; no results keeps the index", () => {
    expect(nextInlineSearchIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextInlineSearchIndex("ArrowDown", 2, 3)).toBe(0);
    expect(nextInlineSearchIndex("ArrowUp", 0, 3)).toBe(2);
    expect(nextInlineSearchIndex("ArrowUp", 2, 3)).toBe(1);
    expect(nextInlineSearchIndex("ArrowDown", 4, 0)).toBe(4);
  });
});

describe("no-barcode (wholesale) shop: BARCODE and SIZE columns off", () => {
  it("spans still add up to the columns shown", async () => {
    const { purchaseLinesColumnCount, purchaseInlineSearchRowSpans, purchaseTotalRowSpans } = await import("./purchaseLinesTable");
    const c = { showSize: false, showBarcode: false, showMrp: false, showGst: true, showDiscPercent: false };
    // tick, SR NO, item, QTY, PUR.RATE, SALE.RATE, GST %, SUB TOTAL, TOTAL, remove, action.
    expect(purchaseLinesColumnCount(c)).toBe(11);
    const search = purchaseInlineSearchRowSpans(c);
    expect(search).toEqual({ search: 1, rest: 8 });
    expect(2 + search.search + search.rest).toBe(11);
    const total = purchaseTotalRowSpans(c);
    // tick + SR NO + item = "Total:", then QTY, then the rest.
    expect(total.label + 1 + total.rest).toBe(11);
    expect(total.label).toBe(3);
  });
});

describe("purchase margin columns", () => {
  it("adds two columns when shown and keeps row spans lined up", async () => {
    const { purchaseLinesColumnCount, purchaseInlineSearchRowSpans, purchaseTotalRowSpans } = await import("./purchaseLinesTable");
    const c = { showSize: true, showMrp: false, showGst: true, showDiscPercent: true };
    expect(purchaseLinesColumnCount({ ...c, showMargin: true })).toBe(purchaseLinesColumnCount(c) + 2);
    const m = { ...c, showMargin: true };
    const s = purchaseInlineSearchRowSpans(m);
    expect(2 + s.search + s.rest).toBe(purchaseLinesColumnCount(m));
    const t = purchaseTotalRowSpans(m);
    expect(t.label + 2 + t.rest).toBe(purchaseLinesColumnCount(m));
  });

  it("margin = sale − (pur − disc %), % on sale rate", async () => {
    const { purchaseLineMargin } = await import("./purchaseLinesTable");
    expect(purchaseLineMargin({ pur_price: 603, sale_price: 900, discount_percent: 0 })).toEqual({ amount: 297, percent: 33 });
    expect(purchaseLineMargin({ pur_price: 1000, sale_price: 1000, discount_percent: 28 })).toEqual({ amount: 280, percent: 28 });
    expect(purchaseLineMargin({ pur_price: 500, sale_price: 0 })).toEqual({ amount: -500, percent: 0 });
  });
});
