// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { TrendzoPosThermalReceipt80mm } from "./TrendzoPosThermalReceipt80mm";

const items = [{ sr: 1, particulars: "TOP FORMAL 5163", barcode: "150013158", qty: 1, rate: 1645, total: 1645 }];

const render = (extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(TrendzoPosThermalReceipt80mm, {
        billNo: "POS/26-27/4444",
        date: new Date(2026, 11, 25, 18, 1),
        items,
        subTotal: 6635,
        grandTotal: 3590,
        settingsOverride: { business_name: "VELVET", purchase_settings: {}, sale_settings: {}, bill_barcode_settings: {} },
        ...extra,
      }),
    ),
  );

describe("Trendzo POS receipt: sale return details", () => {
  it("prints Subtotal and S/R Adjust as their own bold rows", () => {
    const html = render({ saleReturnAdjust: 3045, saleReturns: [] });
    expect(html).toMatch(/tz-summary-strong"><span>Subtotal<\/span><span>₹6,635.00<\/span>/);
    expect(html).toMatch(/tz-summary-strong"><span>S\/R Adjust<\/span><span>- ₹3,045.00<\/span>/);
    expect(html).not.toContain("tz-sale-return-details");
  });

  it("lists returned products with the return amount", () => {
    const html = render({
      saleReturnAdjust: 3045,
      saleReturns: [
        {
          returnNumber: "SR/26-27/12",
          returnDate: "2026-12-25",
          netAmount: 3045,
          items: [
            { name: "DRESS FORMAL 5003", barcode: "150015845", qty: 1, rate: 1750, total: 1750 },
            { name: "TOP KNIT", qty: 1, rate: 1295, total: 1295 },
          ],
        },
      ],
    });
    expect(html).toContain('data-testid="tz-sale-return-details"');
    expect(html).toContain("SALE RETURN DETAILS");
    expect(html).toContain("S/R No: SR/26-27/12");
    expect(html).toContain("25/12/2026");
    expect(html).toContain("DRESS FORMAL 5003");
    expect(html).toContain("1750.00");
    expect(html).toMatch(/tz-sr-total"><span>Return Amount<\/span><span>₹3,045.00<\/span>/);
    expect(html).not.toContain("Adjusted in this bill");
  });

  it("shows the adjusted part when only some of the return was used on this bill", () => {
    const html = render({
      saleReturnAdjust: 1000,
      saleReturns: [{ returnNumber: "SR/1", netAmount: 3045, items: [{ name: "X", qty: 1, rate: 3045, total: 3045 }] }],
    });
    expect(html).toContain("Adjusted in this bill");
  });

  it("waits for the return lines before printing (loading marker) when it must read them", () => {
    expect(render({ saleReturnAdjust: 3045 })).toContain("data-invoice-loading");
    expect(render({ saleReturnAdjust: 0 })).not.toContain("data-invoice-loading");
  });
});
