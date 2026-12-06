import { describe, expect, it } from "vitest";
import {
  billLineValue,
  exclusiveLineTotalHasTax,
  lineTaxableAndGst,
  outwardTotalsFromBills,
} from "@/utils/gstOutwardTotals";
import { saleDocTaxes } from "@/utils/gstAnalysis";
import { computeSaleRevenueBreakdown } from "@/utils/accounting/saleJournalMath";

/**
 * Code review 6 Dec 2026, item A2. The Sales Invoice screen saves an "Exclusive" line WITH GST
 * (10 x 1,000 + 5% is saved as 10,500); POS saves it before tax (10,000). The GST reports read
 * every exclusive line as before tax, so a Sales Invoice bill showed taxable 10,500 / GST 525
 * in GSTR-1, GSTR-3B, HSN and GST Analysis while the books (computeSaleRevenueBreakdown) and
 * the printed bill said 10,000 / 500.
 */
const round2 = (n: number) => Math.round(n * 100) / 100;

describe("an exclusive line total: with GST on a Sales Invoice, before GST on POS", () => {
  it("knows which bills save the line with tax", () => {
    expect(exclusiveLineTotalHasTax("exclusive", "invoice")).toBe(true);
    expect(exclusiveLineTotalHasTax("exclusive", null)).toBe(true);
    expect(exclusiveLineTotalHasTax("exclusive", "pos")).toBe(false);
    expect(exclusiveLineTotalHasTax("exclusive", "POS")).toBe(false);
    expect(exclusiveLineTotalHasTax("inclusive", "invoice")).toBe(false);
    expect(exclusiveLineTotalHasTax("no_gst", "invoice")).toBe(false);
  });

  it("Sales Invoice 10 x 1,000 + 5%: taxable 10,000 and GST 500 (was 10,500 / 525)", () => {
    const line = { line_total: 10500, discount_share: 0, gst_percent: 5 };
    const value = billLineValue(line, "exclusive", "invoice");
    const { taxable, gst } = lineTaxableAndGst(value, 5, "exclusive");
    expect(round2(taxable)).toBe(10000);
    expect(round2(gst)).toBe(500);
  });

  it("Sales Invoice at 18%: taxable 10,000 and GST 1,800 (was 11,800 / 2,124)", () => {
    const value = billLineValue({ line_total: 11800, gst_percent: 18 }, "exclusive", "invoice");
    const { taxable, gst } = lineTaxableAndGst(value, 18, "exclusive");
    expect(round2(taxable)).toBe(10000);
    expect(round2(gst)).toBe(1800);
  });

  it("the bill discount (a before-tax amount) comes off after the tax is taken out", () => {
    // 10,000 before tax, bill discount 1,000: GST on 9,000.
    const value = billLineValue({ line_total: 10500, discount_share: 1000, gst_percent: 5 }, "exclusive", "invoice");
    const { taxable, gst } = lineTaxableAndGst(value, 5, "exclusive");
    expect(round2(taxable)).toBe(9000);
    expect(round2(gst)).toBe(450);
  });

  it("POS exclusive and every inclusive bill are read as before", () => {
    expect(billLineValue({ line_total: 10000, discount_share: 500, gst_percent: 5 }, "exclusive", "pos")).toBe(9500);
    expect(billLineValue({ line_total: 10500, discount_share: 500, gst_percent: 5 }, "inclusive", "invoice")).toBe(10000);
    expect(billLineValue({ line_total: 10500, discount_share: 500, gst_percent: 5 }, "inclusive", "pos")).toBe(10000);
    expect(billLineValue({ line_total: 800, discount_share: 0, gst_percent: 0 }, "no_gst", "invoice")).toBe(800);
  });
});

describe("GSTR-3B outward totals and GST Analysis agree with the books", () => {
  const lines = [
    { sale_id: "si", line_total: 10500, discount_share: 0, gst_percent: 5 },
    { sale_id: "si", line_total: 2360, discount_share: 0, gst_percent: 18 },
  ];

  it("outwardTotalsFromBills: a Sales Invoice exclusive bill", () => {
    const totals = outwardTotalsFromBills(
      [{ id: "si", sale_type: "invoice", tax_type: "exclusive", customerGstin: "" }],
      lines,
      { businessGstin: "27AAAAA0000A1Z5", saleSettings: null },
    );
    expect(round2(totals.taxable)).toBe(12000);
    expect(round2(totals.cgst + totals.sgst + totals.igst)).toBe(860);
  });

  it("the same figures as the sale journal", () => {
    const books = computeSaleRevenueBreakdown(lines, { taxType: "exclusive", saleType: "invoice", flatDiscount: 0 });
    expect(books.gst.taxableAmount).toBe(12000);
    expect(books.gst.totalGst).toBe(860);
  });

  it("saleDocTaxes (GST Analysis): Sales Invoice with tax, POS before tax, debit note as saved", () => {
    const header = { id: "si", date: "2026-11-05", number: "INV/1", party: "A", gstin: "", billValue: 12860 };
    const invoice = saleDocTaxes(header, lines, "exclusive", "27AAAAA0000A1Z5", { saleType: "invoice" });
    expect(round2(invoice.taxable)).toBe(12000);
    expect(round2(invoice.cgst + invoice.sgst + invoice.igst)).toBe(860);

    const posLines = [{ line_total: 10000, discount_share: 0, gst_percent: 5 }];
    const pos = saleDocTaxes(header, posLines, "exclusive", "27AAAAA0000A1Z5", { saleType: "pos" });
    expect(round2(pos.taxable)).toBe(10000);
    expect(round2(pos.cgst + pos.sgst + pos.igst)).toBe(500);

    // No sale type given (debit notes, older callers): the line is taken as saved.
    const asSaved = saleDocTaxes(header, posLines, "exclusive", "27AAAAA0000A1Z5");
    expect(round2(asSaved.taxable)).toBe(10000);
  });
});

describe("other state (IGST) needs a full GSTIN", () => {
  it("reads the state only from a 15-character GSTIN", async () => {
    const { isInterState } = await import("@/utils/gstRegisterUtils");
    const shop = "27AAAAA0000A1Z5";
    expect(isInterState(shop, "24AAAAA0000A1Z5")).toBe(true);
    expect(isInterState(shop, " 24aaaaa0000a1z5 ")).toBe(true);
    expect(isInterState(shop, "27BBBBB1111B1Z5")).toBe(false);
    // Was IGST by the first two characters; the GSTR-1 file already said CGST + SGST.
    expect(isInterState(shop, "NA")).toBe(false);
    expect(isInterState(shop, "URP")).toBe(false);
    expect(isInterState(shop, "24ABCDE")).toBe(false);
    expect(isInterState(shop, "")).toBe(false);
    expect(isInterState(shop, null)).toBe(false);
    expect(isInterState(null, "24AAAAA0000A1Z5")).toBe(false);
  });
});

describe("GSTR-3B input credit", () => {
  it("takes purchase returns off and shows other-state purchases as IGST", async () => {
    const { inwardTotalsForGstr3b } = await import("@/utils/gstOutwardTotals");
    const shop = "27AAAAA0000A1Z5";
    const totals = inwardTotalsForGstr3b(
      [
        { net_amount: 105000, gst_amount: 5000, suppliers: { gst_number: "27BBBBB1111B1Z5" } },
        { net_amount: 105000, gst_amount: 5000, suppliers: { gst_number: "24CCCCC2222C1Z5" } },
        { net_amount: 1000, gst_amount: 0, suppliers: null },
      ],
      [{ net_amount: 21000, gst_amount: 1000, suppliers: { gst_number: "27BBBBB1111B1Z5" } }],
      shop,
    );
    expect(totals.taxable).toBe(100000 + 100000 + 1000 - 20000);
    expect(totals.gst).toBe(9000);
    expect(totals.igst).toBe(5000);
  });

  it("the GSTR-3B tab leaves out cancelled purchases and counts every sale return", () => {
    const fs = require("node:fs") as typeof import("node:fs");
    const source = fs.readFileSync("src/pages/GSTReports.tsx", "utf8");
    expect(source).toContain('.not("is_cancelled", "is", true)');
    expect(source).not.toContain('.in("refund_type", ["credit_note", "exchange"])');
    expect(source).toContain("inwardTotalsForGstr3b(purchaseData, purchaseReturnData, businessGSTIN)");
    expect(source).not.toMatch(/new Date\(fromDate\);\s*\n\s*const toDateObj = new Date\(toDate\);/);
  });
});
