import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  billLineValue as sharedBillLineValue,
  einvoiceBillTaxType,
  einvoiceSaleValues,
  exclusiveLineTotalHasTax as sharedExclusiveHasTax,
  lineTaxableAndGst as sharedLineTaxableAndGst,
  normalizeEInvoiceTaxType,
  splitCgstSgst,
  evenGst,
} from "../../supabase/functions/_shared/einvoiceSaleValues";
import { billLineValue, exclusiveLineTotalHasTax, lineTaxableAndGst } from "@/utils/gstOutwardTotals";
import { normalizeGstTaxType } from "@/utils/gstRegisterUtils";

/** IRP's own check: AssVal + GST + OthChrg - Discount + RndOffAmt = TotInvVal. */
function sumHolds(v: ReturnType<typeof einvoiceSaleValues>) {
  return Math.abs(v.assVal + v.gstTotal + v.othChrg - v.discount + v.rndOffAmt - v.totInvVal) < 0.005;
}

describe("e-invoice values of a regular B2B bill (review B5)", () => {
  it("Sale Bill, exclusive, 10 x 1,000 at 18%, bill discount 1,000, freight 500: GST 1,620 as on the bill", () => {
    // The Sale Bill saves an exclusive line WITH tax (11,800) and the discount share before tax.
    const v = einvoiceSaleValues(
      { sale_type: "invoice", net_amount: 11120, other_charges: 500 },
      [{ quantity: 10, unit_price: 1000, line_total: 11800, discount_share: 1000, gst_percent: 18 }],
      "exclusive",
    );
    expect(v.assVal).toBe(9000);
    expect(v.gstTotal).toBe(1620); // was 1,800
    expect(v.othChrg).toBe(500); // was 0
    expect(v.discount).toBe(0);
    expect(v.totInvVal).toBe(11120);
    expect(v.rndOffAmt).toBe(0);
    expect(sumHolds(v)).toBe(true);
    expect(v.lines[0].values).toMatchObject({ totAmt: 10000, discount: 1000, assAmt: 9000, gst: 1620, totItemVal: 10620 });
  });

  it("Sale Bill, inclusive, 10 x 1,180, bill discount 1,180: GST 1,620", () => {
    const v = einvoiceSaleValues(
      { sale_type: "invoice", net_amount: 10620 },
      [{ quantity: 10, unit_price: 1180, line_total: 11800, discount_share: 1180, gst_percent: 18 }],
      "inclusive",
    );
    expect(v.assVal).toBe(9000);
    expect(v.gstTotal).toBe(1620);
    expect(sumHolds(v)).toBe(true);
  });

  it("POS exclusive bill: line_total is before tax there, GST is added on top", () => {
    const v = einvoiceSaleValues(
      { sale_type: "pos", net_amount: 1050 },
      [{ quantity: 1, unit_price: 1000, line_total: 1000, discount_share: 0, gst_percent: 5 }],
      "exclusive",
    );
    expect(v.assVal).toBe(1000);
    expect(v.gstTotal).toBe(50);
    expect(sumHolds(v)).toBe(true);
  });

  it("points redeemed are the invoice discount (after tax), round-off makes up the paisa", () => {
    const v = einvoiceSaleValues(
      { sale_type: "invoice", net_amount: 1000, points_redeemed_amount: 50 },
      [
        { quantity: 1, unit_price: 525, line_total: 525, gst_percent: 5 },
        { quantity: 1, unit_price: 524.6, line_total: 524.6, gst_percent: 5 },
      ],
      "inclusive",
    );
    expect(v.discount).toBe(50);
    expect(v.totInvVal).toBe(1000);
    expect(Math.abs(v.rndOffAmt)).toBeLessThan(1);
    expect(sumHolds(v)).toBe(true);
  });

  it("deleted lines are left out; a sale return adjusted on the bill does not lower the invoice value", () => {
    const v = einvoiceSaleValues(
      { sale_type: "pos", net_amount: 800, sale_return_adjust: 250 },
      [
        { quantity: 1, unit_price: 1050, line_total: 1050, gst_percent: 5 },
        { quantity: 1, unit_price: 500, line_total: 500, gst_percent: 5, deleted_at: "2026-12-01" },
      ],
      "inclusive",
    );
    expect(v.lines).toHaveLength(1);
    expect(v.totInvVal).toBe(1050);
    expect(v.assVal + v.gstTotal).toBeCloseTo(1050, 2);
    expect(sumHolds(v)).toBe(true);
  });

  it("CGST and SGST are always equal (IRP rejects unequal halves)", () => {
    expect(splitCgstSgst(1620)).toEqual({ cgst: 810, sgst: 810 });
    expect(splitCgstSgst(12.35)).toEqual({ cgst: 6.18, sgst: 6.18 });
    expect(splitCgstSgst(0.03)).toEqual({ cgst: 0.02, sgst: 0.02 });
    expect(evenGst(12.35)).toBe(12.36);
    expect(evenGst(12.34)).toBe(12.34);
  });

  it("intra-state: odd-paisa line GST is made even, round-off keeps the IRP sum", () => {
    // 247 taxable at 5% = 12.35 GST (odd paise)
    const v = einvoiceSaleValues(
      { sale_type: "invoice", net_amount: 259 },
      [{ quantity: 1, unit_price: 259.35, line_total: 259.35, gst_percent: 5 }],
      "inclusive",
      { intraState: true },
    );
    const line = v.lines[0].values;
    expect(line.gst).toBe(12.36);
    const { cgst, sgst } = splitCgstSgst(line.gst);
    expect(cgst).toBe(sgst);
    expect(Math.round((cgst + sgst) * 100)).toBe(Math.round(line.gst * 100));
    expect(Math.round(line.totItemVal * 100)).toBe(Math.round((line.assAmt + cgst + sgst) * 100));
    expect(sumHolds(v)).toBe(true);
  });

  it("the bill's tax type, else the shop's POS / sale default", () => {
    expect(einvoiceBillTaxType("Exclusive", "invoice", null)).toBe("exclusive");
    expect(einvoiceBillTaxType(null, "pos", { default_tax_type: "inclusive", default_pos_tax_type: "exclusive" })).toBe("exclusive");
    expect(einvoiceBillTaxType("", "invoice", { default_tax_type: "exclusive", default_pos_tax_type: "inclusive" })).toBe("exclusive");
    expect(einvoiceBillTaxType(null, "invoice", null)).toBe("inclusive");
  });
});

describe("the server copy of the GST line rules stays equal to GSTR-1's", () => {
  const types = ["inclusive", "exclusive", "no_gst"] as const;
  const saleTypes = ["pos", "invoice", null];
  const lines = [
    { line_total: 11800, discount_share: 1000, gst_percent: 18 },
    { line_total: 1049.5, discount_share: 12.34, gst_percent: 5 },
    { line_total: 0, discount_share: 0, gst_percent: 12 },
    { line_total: 500, discount_share: null, gst_percent: null },
  ];
  it("billLineValue, exclusiveLineTotalHasTax, lineTaxableAndGst, tax type names", () => {
    for (const t of types) {
      for (const st of saleTypes) {
        expect(sharedExclusiveHasTax(t, st)).toBe(exclusiveLineTotalHasTax(t, st));
        for (const l of lines) expect(sharedBillLineValue(l, t, st)).toBeCloseTo(billLineValue(l, t, st), 9);
      }
      for (const [v, r] of [[1180, 18], [1000, 5], [0, 0], [99.99, 12]] as const) {
        expect(sharedLineTaxableAndGst(v, r, t)).toEqual(lineTaxableAndGst(v, r, t));
      }
    }
    for (const raw of ["Exclusive", "gst-exclusive", "Without GST", "bill of supply", "inclusive", "", null, "x"]) {
      expect(normalizeEInvoiceTaxType(raw)).toBe(normalizeGstTaxType(raw));
    }
  });

  it("generate-einvoice uses them, with freight and the IRP sum", () => {
    const src = readFileSync("supabase/functions/generate-einvoice/index.ts", "utf8");
    expect(src).toContain("einvoiceSaleValues(");
    expect(src).toContain("OthChrg: billValues.othChrg,");
    expect(src).toContain("RndOffAmt: billValues.rndOffAmt,");
    expect(src).not.toContain("item.line_total / (1 + gstRate / 100)");
  });
});
