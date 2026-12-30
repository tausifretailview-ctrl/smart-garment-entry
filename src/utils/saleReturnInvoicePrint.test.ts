import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  SALE_RETURN_INVOICE_TITLE,
  buildSaleReturnCreditPrintInfo,
  buildSaleReturnInvoicePrint,
  saleReturnUsesInvoiceFormat,
} from "./saleReturnPrintMeta";
import { getSaleReturnInvoicePrintPageStyle } from "./invoicePrintFormat";
import { TaxInvoiceTemplate } from "@/components/invoice-templates/TaxInvoiceTemplate";

const here = dirname(fileURLToPath(import.meta.url));

// BABJII ENTERPRISES SR/26-27/43 (photo, 25 Dec 2026): inclusive 5% lines.
const babjiiInclusive = {
  return_number: "SR/26-27/43",
  credit_note_number: "CN/26-27/1",
  original_sale_number: "INV/26-27/307",
  gross_amount: 1649,
  gst_amount: 78.52,
  net_amount: 1649,
  notes: null,
  items: [
    { product_name: "38507002-Tsukisho V2 IDP", size: "7", color: "Black", barcode: "1", hsn_code: "6404", quantity: 1, unit_price: 1499, gst_percent: 5, line_total: 1499 },
    { product_name: "TRANSPORT", size: "", color: null, barcode: null, quantity: 1, unit_price: 150, gst_percent: 5, line_total: 150 },
  ],
};

describe("Sale Return in Sale Invoice format", () => {
  it("always on (no switch), except thermal paper", () => {
    expect(saleReturnUsesInvoiceFormat({ sale_return_invoice_format: true }, "a4")).toBe(true);
    expect(saleReturnUsesInvoiceFormat({ sale_return_invoice_format: true }, "a5")).toBe(true);
    expect(saleReturnUsesInvoiceFormat({ sale_return_invoice_format: true }, "thermal")).toBe(false);
    expect(saleReturnUsesInvoiceFormat({}, "a4")).toBe(true);
    expect(saleReturnUsesInvoiceFormat(null, "a4")).toBe(true);
    expect(saleReturnUsesInvoiceFormat({ sale_return_invoice_format: false }, "a4")).toBe(true);
  });

  it("inclusive return: lines keep GST inside, no round off, inclusive tax type", () => {
    const p = buildSaleReturnInvoicePrint(babjiiInclusive);
    expect(p.taxType).toBe("inclusive");
    expect(p.subTotal).toBe(1649);
    expect(p.grandTotal).toBe(1649);
    expect(p.roundOff).toBe(0);
    expect(p.discount).toBe(0);
    expect(p.items[0]).toMatchObject({ sr: 1, qty: 1, rate: 1499, total: 1499, gstPercent: 5, hsn: "6404", size: "7" });
  });

  it("exclusive return: GST added below, round off carried", () => {
    const p = buildSaleReturnInvoicePrint({
      gross_amount: 1000,
      gst_amount: 50,
      net_amount: 1050.4,
      items: [{ product_name: "SHIRT", quantity: 1, unit_price: 1000, gst_percent: 5, line_total: 1000 }],
    });
    expect(p.taxType).toBe("exclusive");
    expect(p.roundOff).toBeCloseTo(0.4, 2);
    expect(p.discount).toBe(0);
  });

  it("reference line carries CN number, original invoice and CN status", () => {
    const credit_info = buildSaleReturnCreditPrintInfo({
      net_amount: 9144,
      availableAmount: 0,
      actual_adjusted_amt: 9144,
      redeemedBills: [{ saleNumber: "INV/26-27/307", amount: 9144 }],
    });
    const p = buildSaleReturnInvoicePrint({ ...babjiiInclusive, credit_info, notes: "Damaged" });
    expect(p.reference).toContain("Credit Note No: CN/26-27/1");
    expect(p.reference).toContain("Against Invoice: INV/26-27/307");
    expect(p.reference).toContain("CN Status: ADJUSTED");
    expect(p.reference).toContain("on INV/26-27/307");
    expect(p.notes).toBe("Damaged");
  });

  it("page size follows the invoice template / paper", () => {
    expect(getSaleReturnInvoicePrintPageStyle("professional", "a4")).toContain("A4 portrait");
    expect(getSaleReturnInvoicePrintPageStyle("wholesale-size-a4-landscape", "a4")).toContain("A4 landscape");
    expect(getSaleReturnInvoicePrintPageStyle("professional", "a5-horizontal")).toContain("A5 landscape");
  });

  it("invoice templates print the credit note title instead of TAX INVOICE", () => {
    const html = renderToStaticMarkup(
      createElement(TaxInvoiceTemplate as never, {
        businessName: "BABJII",
        address: "Mumbai",
        mobile: "1",
        invoiceNumber: "SR/26-27/43",
        invoiceDate: new Date("2026-12-21"),
        customerName: "SHOE VILLA",
        items: [],
        subtotal: 0,
        discount: 0,
        taxableAmount: 0,
        grandTotal: 1649,
        creditNoteTitle: SALE_RETURN_INVOICE_TITLE,
      }),
    );
    expect(html).toContain(SALE_RETURN_INVOICE_TITLE);
    expect(html).not.toContain("TAX INVOICE");
  });

  it("InvoiceWrapper hides the UPI pay QR on a credit note and passes the title on", () => {
    const tsx = readFileSync(join(here, "../components/InvoiceWrapper.tsx"), "utf8");
    expect(tsx).toContain("const upiId = isCreditNote ? ''");
    expect(tsx).toContain("creditNoteTitle,");
  });
});
