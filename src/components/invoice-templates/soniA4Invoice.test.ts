import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SoniA4Template, type SoniA4TemplateProps } from "./SoniA4Template";
import { computeSoniPayment, soniAmountInWords, soniPlaceOfSupply } from "@/utils/soniA4Invoice";

// Made-up shop and customer.
const base: SoniA4TemplateProps = {
  businessName: "DEMO GARMENTS PVT LTD",
  address: "Shop 4, Demo Market, Station Road, Thane, Maharashtra, 401107",
  mobile: "9000000001",
  email: "demo@example.com",
  gstNumber: "27AAAAA0000A1Z5",
  invoiceNumber: "853",
  invoiceDate: new Date(2026, 7, 12),
  dueDate: new Date(2026, 8, 11),
  customerName: "Test Customer",
  customerAddress: "12 Sample Street, Indiranagar, Bangalore, Karnataka, 560038",
  shippingAddress: "Warehouse 7, Whitefield, Bangalore, Karnataka, 560066",
  customerMobile: "9000000002",
  customerGSTIN: "29BBBBB1111B1Z5",
  salesman: "Ravi",
  taxType: "exclusive",
  items: [
    { sr: 1, particulars: "T -SHIRT", size: "", barcode: "", hsn: "61091000", sp: 185, qty: 30, rate: 185, total: 5550, gstPercent: 5 },
    { sr: 2, particulars: "PACKING AND FORWARDING", size: "", barcode: "", hsn: "9965", sp: 500, qty: 1, rate: 500, total: 500, gstPercent: 5 },
  ],
  discount: 0,
  taxableAmount: 6050,
  igstAmount: 302.5,
  roundOff: 0.5,
  grandTotal: 6353,
  paymentMethod: "multiple",
  cashAmount: 500,
  upiAmount: 665,
  paidAmount: 1165,
  termsConditions: ["Goods once sold will not be taken back.", "Subject to Mumbai jurisdiction only."],
};

const html = (p: Partial<SoniA4TemplateProps> = {}) => renderToStaticMarkup(createElement(SoniA4Template, { ...base, ...p }));
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("Soni A4 invoice", () => {
  it("prints the sample bill: items with tax, IGST, total, mix payment and balance", () => {
    const h = html();
    const t = text(h);
    if (process.env.SONI_SAMPLE_HTML) writeFileSync(process.env.SONI_SAMPLE_HTML, h);
    expect(t).toContain("DEMO GARMENTS PVT LTD");
    expect(t).toContain("Invoice No.: 853");
    expect(t).toContain("Salesman: Ravi");
    expect(t).toContain("SHIP TO");
    expect(t).toContain("Warehouse 7, Whitefield");
    expect(t).toContain("Place of Supply: Karnataka");
    expect(t).toContain("277.5 (5%)");
    expect(t).toContain("5,827.5");
    expect(t).toContain("IGST @5%");
    expect(h).toMatch(/data-testid="soni-total"[^>]*>₹ 6,353</);
    expect(t).toContain("Mix (Cash + UPI)");
    expect(t).toContain("Received Amount ₹ 1,165");
    expect(h).toMatch(/data-testid="soni-balance"[^>]*>₹ 5,188</);
    expect(t).toContain("Six Thousand Three Hundred Fifty Three Rupees");
  });

  it("prints a COD bill's balance as COD to collect", () => {
    const h = html({ isCod: true, paymentMethod: "multiple", cashAmount: 1000, upiAmount: 0, paidAmount: 1000 });
    const t = text(h);
    expect(h).toMatch(/data-testid="soni-cod"[^>]*>₹ 5,353</);
    expect(t).toContain("Cash + COD");
    const full = text(html({ isCod: true, paymentMethod: "pay_later", cashAmount: 0, upiAmount: 0, paidAmount: 0 }));
    expect(full).toContain("COD to collect ₹ 6,353");
  });

  it("local bill shows CGST + SGST", () => {
    const t = text(html({ customerGSTIN: "27CCCCC2222C1Z5", igstAmount: 0, cgstAmount: 151.25, sgstAmount: 151.25 }));
    expect(t).toContain("CGST @2.5%");
    expect(t).toContain("SGST @2.5%");
    expect(t).toContain("Place of Supply: Maharashtra");
  });
});

describe("Soni payment summary", () => {
  it("single cash bill", () => {
    const p = computeSoniPayment({ amountDue: 1000, paymentMethod: "cash", paidAmount: 1000 });
    expect(p.modes).toEqual([{ label: "Cash", amount: 1000 }]);
    expect(p.balance).toBe(0);
    expect(p.modeText).toBe("Cash");
  });
  it("credit bill", () => {
    const p = computeSoniPayment({ amountDue: 1000, paymentMethod: "pay_later" });
    expect(p.modeText).toBe("Credit");
    expect(p.balance).toBe(1000);
  });
  it("collected COD", () => {
    const p = computeSoniPayment({ amountDue: 1000, paymentMethod: "upi", upiAmount: 1000, paidAmount: 1000, isCod: true, paymentStatus: "completed" });
    expect(p.codToCollect).toBe(0);
    expect(p.modeText).toBe("COD · UPI");
  });
  it("words and place of supply", () => {
    expect(soniAmountInWords(6353)).toBe("Six Thousand Three Hundred Fifty Three Rupees");
    expect(soniPlaceOfSupply({ sellerGstin: "27AAAAA0000A1Z5", isInterState: false })).toBe("Maharashtra");
  });
});
