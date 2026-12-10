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
