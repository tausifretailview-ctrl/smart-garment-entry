/** @vitest-environment jsdom */
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PurchaseBillPrint } from "./PurchaseBillPrint";

const items = [{ id: "1", productName: "TRYLO PANTY", qty: 5, purPrice: 603, gstPercent: 5, lineTotal: 3015, salePrice: 900 }];
const bill = { software_bill_no: "PUR/1", bill_date: "2026-12-10", total_qty: 5 };

describe("PurchaseBillPrint margin columns", () => {
  it("shows margin ₹ and % when on", () => {
    const html = renderToStaticMarkup(<PurchaseBillPrint bill={bill} items={items} itemLayout="standard" showMargin />);
    expect(html).toContain("Margin ₹");
    expect(html).toContain("₹297.00");
    expect(html).toContain("33.00%");
  });

  it("size grid shows them too", () => {
    const html = renderToStaticMarkup(<PurchaseBillPrint bill={bill} items={items} itemLayout="size-grid" showMargin />);
    expect(html).toContain("33.00%");
  });

  it("hidden when off", () => {
    const html = renderToStaticMarkup(<PurchaseBillPrint bill={bill} items={items} itemLayout="standard" />);
    expect(html).not.toContain("Margin ₹");
  });
});

describe("PurchaseBillPrint GST-inclusive view", () => {
  const lines = [
    { id: "1", productName: "IMP PANT", size: "M", color: "BLUE", hsn: "62034200", qty: 7, purPrice: 895, gstPercent: 5, lineTotal: 6265, salePrice: 1799 },
  ];
  const b = { ...bill, gross_amount: 6265, discount_amount: 0, gst_amount: 313.25, net_amount: 6578 };

  it("hides size/colour, adds GST amt, rates and margin include GST, no GST total row", () => {
    const html = renderToStaticMarkup(
      <PurchaseBillPrint bill={b} items={lines} itemLayout="standard" showMargin showSalePrice gstInclusive />,
    );
    expect(html).not.toContain(">Size<");
    expect(html).not.toContain(">Color<");
    expect(html).not.toContain("BLUE");
    expect(html).toContain("GST Amt");
    expect(html).toContain("₹939.75"); // 895 + 5%
    expect(html).toContain("₹313.25"); // GST on 6,265
    expect(html).toContain("₹6,578.25"); // amount incl. GST
    expect(html).toContain("₹859.25"); // 1,799 − 939.75
    expect(html).toContain("Gross (incl. GST)");
    expect(html).not.toContain("<span>GST</span>");
  });

  it("size grid hides colour and shows rate with GST", () => {
    const html = renderToStaticMarkup(
      <PurchaseBillPrint bill={b} items={lines} itemLayout="size-grid" gstInclusive />,
    );
    expect(html).not.toContain(">Color<");
    expect(html).toContain("₹939.75");
  });
});
