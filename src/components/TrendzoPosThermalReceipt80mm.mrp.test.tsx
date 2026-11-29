// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { TrendzoPosThermalReceipt80mm } from "./TrendzoPosThermalReceipt80mm";

const items = [
  { sr: 1, particulars: "Cotton Casual Shirt", barcode: "10001001", qty: 2, rate: 450, total: 900, mrp: 499, listMrp: 499 },
  { sr: 2, particulars: "Formal Trouser", barcode: "10001010", qty: 1, rate: 650, total: 650, mrp: 650, listMrp: null },
];

const render = (purchaseSettings: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(TrendzoPosThermalReceipt80mm, {
        billNo: "POS/26-27/1",
        date: new Date(2026, 10, 29, 13, 12),
        items,
        subTotal: 1550,
        grandTotal: 1550,
        settingsOverride: { business_name: "ADTECH AGENCY", purchase_settings: purchaseSettings, sale_settings: {}, bill_barcode_settings: {} },
        ...extra,
      }),
    ),
  );

const headCells = (html: string) =>
  [...html.matchAll(/<div class="tz-items-head">([\s\S]*?)<\/div>/g)][0][1].match(/>([A-Z]+)</g)!.map((s) => s.slice(1, -1));

describe("Trendzo POS receipt: MRP column", () => {
  it("Enable MRP field on: MRP comes first, then Rate; the item's own MRP, blank when it has none", () => {
    const html = render({ show_mrp: true });
    expect(headCells(html)).toEqual(["ITEM", "QTY", "MRP", "RATE", "AMT"]);
    expect(html).toContain('data-testid="tz-items-mrp"');
    const rows = html.split('class="tz-items-row tz-items-row-mrp"').slice(1);
    expect(rows).toHaveLength(2);
    // Shirt: qty 2, MRP 499, rate 450, amount 900 — in that order.
    expect(rows[0].match(/tz-items-num">([^<]*)</g)!.map((s) => s.replace(/.*">/, "").replace("<", ""))).toEqual(["2", "499.00", "450.00", "900.00"]);
    // Trouser has no MRP: the column is empty, not its sale price.
    expect(rows[1].match(/tz-items-num">([^<]*)</g)!.map((s) => s.replace(/.*">/, "").replace("<", ""))).toEqual(["1", "", "650.00", "650.00"]);
  });

  it("Enable MRP field off: the receipt is as before (no MRP column)", () => {
    const html = render({ show_mrp: false });
    expect(headCells(html)).toEqual(["ITEM", "QTY", "RATE", "AMT"]);
    expect(html).not.toContain("tz-items-mrp");
    expect(render({})).not.toContain("tz-items-mrp");
  });

  it("the caller can turn the column on or off for one print", () => {
    expect(render({ show_mrp: false }, { showMrp: true })).toContain("tz-items-mrp");
    expect(render({ show_mrp: true }, { showMrp: false })).not.toContain("tz-items-mrp");
  });
});
