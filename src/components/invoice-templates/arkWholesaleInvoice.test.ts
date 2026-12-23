import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArkWholesaleTemplate, buildArkInvoice, paginateArkLines } from "./ArkWholesaleTemplate";

const line = (particulars: string, size: string, qty: number, rate: number, extra: Record<string, unknown> = {}) => ({
  particulars,
  color: "Blue",
  hsn: "62034200",
  size,
  qty,
  rate,
  mrp: 999,
  gstPercent: 5,
  total: qty * rate,
  ...extra,
});

describe("ARK wholesale totals", () => {
  it("exclusive bill: Sub Total − Discount + GST = Total", () => {
    // Taxable lines 8,800, ₹300 bill discount → 8,500 + 5% GST 425 = 8,925.
    const items = [line("Cotton Shirt", "38", 2, 650), line("Cotton Shirt", "40", 2, 650), line("Trouser", "32", 8, 775)];
    const { lines, totals, totalQty } = buildArkInvoice({
      items,
      taxType: "exclusive",
      discount: 300,
      taxableAmount: 8500,
      cgstAmount: 212.5,
      sgstAmount: 212.5,
      grandTotal: 8925,
    });
    expect(lines).toHaveLength(2);
    expect(lines[0].sizeQtyList).toEqual([
      { size: "38", qty: 2 },
      { size: "40", qty: 2 },
    ]);
    expect(totalQty).toBe(12);
    expect(totals.subTotal).toBe(8800);
    expect(totals.discount).toBe(300);
    expect(totals.roundOff).toBe(0);
    expect(totals.subTotal - totals.discount + totals.cgst + totals.sgst).toBeCloseTo(totals.total, 2);
  });

  it("lines saved with GST inside print their taxable value", () => {
    // Sale Bill exclusive saves 1,000 + 5% as line total 1,050.
    const { lines, totals } = buildArkInvoice({
      items: [line("Kurta", "M", 1, 1000, { total: 1050 })],
      taxType: "exclusive",
      discount: 0,
      taxableAmount: 1000,
      cgstAmount: 25,
      sgstAmount: 25,
      grandTotal: 1050,
    });
    expect(lines[0].amount).toBeCloseTo(1000, 2);
    expect(lines[0].rate).toBe(1000);
    expect(totals.subTotal).toBe(1000);
    expect(totals.roundOff).toBe(0);
  });

  it("round off shows the paise gap to the bill total", () => {
    const { totals } = buildArkInvoice({
      items: [line("Kurta", "M", 3, 333)],
      taxType: "exclusive",
      discount: 0,
      taxableAmount: 999,
      cgstAmount: 24.98,
      sgstAmount: 24.98,
      grandTotal: 1049,
    });
    expect(totals.roundOff).toBe(0.04);
  });
});

describe("ARK wholesale print", () => {
  const render = (count: number) =>
    renderToStaticMarkup(
      createElement(ArkWholesaleTemplate, {
        businessName: "ARK",
        address: "Surat",
        mobile: "9999999999",
        invoiceNumber: "INV/1",
        invoiceDate: new Date(2026, 11, 23),
        customerName: "Buyer",
        items: Array.from({ length: count }, (_, i) => line(`ART-${i + 1}`, "38", 1, 100)),
        subtotal: count * 100,
        discount: 50,
        taxableAmount: count * 100 - 50,
        cgstAmount: (count * 100 - 50) * 0.025,
        sgstAmount: (count * 100 - 50) * 0.025,
        taxType: "exclusive",
        grandTotal: (count * 100 - 50) * 1.05,
      }),
    );

  it("shows Sub Total, Discount, GST and Total Amount in order", () => {
    const html = render(3);
    const order = ["ark-subtotal", "ark-discount", "ark-cgst", "ark-sgst", "ark-total"].map((id) => html.indexOf(`"${id}"`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain("Less: Discount (16.67%)");
    expect(html).toContain("table-layout:auto");
  });

  it("splits long bills over full pages, totals only on the last", () => {
    expect(paginateArkLines(Array.from({ length: 30 }, (_, i) => i)).map((p) => p.length)).toEqual([15, 14, 1]);
    const html = render(30);
    expect((html.match(/class="invoice-page modern-wholesale-page ark-wholesale-page"/g) || []).length).toBe(3);
    expect((html.match(/ark-totals/g) || []).length).toBe(1);
  });
});
