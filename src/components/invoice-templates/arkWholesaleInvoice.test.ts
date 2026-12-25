import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArkWholesaleTemplate, buildArkInvoice, paginateArkByHeight } from "./ArkWholesaleTemplate";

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

describe("ARK wholesale GST-inclusive bill with a flat discount", () => {
  it("Sub Total − Discount + GST = Total, discount on the taxable basis", () => {
    // 10 × ₹1,050 incl. 5% = 10,500; 66% flat bill discount 6,930 → net 3,570 (taxable 3,400 + GST 170).
    const { lines, totals, hsnRows } = buildArkInvoice({
      items: [line("Shoe", "8", 10, 1050, { mrp: 1050 })],
      taxType: "inclusive",
      discount: 6930,
      igstAmount: 999, // wrapper figure is ignored for inclusive bills
      grandTotal: 3570,
    });
    expect(lines[0].amount).toBeCloseTo(10000, 2);
    expect(totals.subTotal).toBe(10000);
    expect(totals.discount).toBe(6600);
    expect(Math.round(totals.discountPercent)).toBe(66);
    expect(totals.igst).toBe(170);
    expect(totals.cgst).toBe(0);
    expect(totals.roundOff).toBe(0);
    expect(hsnRows[0]).toMatchObject({ taxable: 3400, tax: 170 });
  });

  it("goes by the bill total when the saved discount doesn't explain it", () => {
    const { totals } = buildArkInvoice({
      items: [line("Shoe", "8", 10, 1050)],
      taxType: "inclusive",
      discount: 0,
      cgstAmount: 1,
      sgstAmount: 1,
      grandTotal: 3570,
    });
    expect(totals.subTotal - totals.discount + totals.cgst + totals.sgst + totals.roundOff).toBeCloseTo(3570, 2);
    expect(totals.roundOff).toBe(0);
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
    // 12 mm rows: 18 fill a sheet; the last sheet keeps at least a row beside the totals.
    const pages = paginateArkByHeight(Array.from({ length: 30 }, (_, i) => i), () => 12, 80);
    expect(pages.reduce((s, p) => s + p.length, 0)).toBe(30);
    expect(pages.map((p) => p.length)).toEqual([18, 11, 1]);
    expect(pages[pages.length - 1].length).toBeGreaterThan(0);
    const html = render(30);
    expect((html.match(/data-testid="ark-page"/g) || []).length).toBeGreaterThanOrEqual(2);
    expect((html.match(/ark-totals/g) || []).length).toBe(1);
  });
});
