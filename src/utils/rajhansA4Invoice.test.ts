import { describe, expect, it } from "vitest";
import {
  computeRajhansInvoice,
  estimateRajhansRowMm,
  rajhansAmountInWords,
  rajhansArtNo,
  rajhansDate,
  rajhansDescription,
  rajhansDiscText,
  rajhansDiscountPercent,
  rajhansSplitNote,
  rajhansSplitUdyam,
  rajhansTotalQtyUnit,
} from "./rajhansA4Invoice";

const MH = "27AAGFK5668Q1ZF";
const MH2 = "27ADMPG7924L1Z1";

/** The KRAZYKAT KNITWEAR sample bill: 78 pcs, 12 % trade discount, 2.5 % + 2.5 % GST. */
const krazykat = [
  [22, 21, 130], [24, 21, 140], [26, 15, 145], [28, 6, 150], [30, 6, 160], [34, 3, 170], [36, 6, 180],
].map(([size, qty, rate]) => {
  const taxable = qty * rate * 0.88;
  return {
    particulars: "CARLOS T SHIRT",
    style: "101",
    size: String(size),
    hsn: "61099010",
    qty,
    rate,
    // Exclusive bill: the line total holds GST.
    total: Math.round(taxable * 1.05 * 100) / 100,
    gstPercent: 5,
    discountPercent: 12,
  };
});

describe("Rajhans A4 (Krazykat layout) figures", () => {
  it("matches the Krazykat sample: 12 % in each line's Disc %, amounts 9,939.60, GST 248.49 + 248.49, total 10,437", () => {
    const inv = computeRajhansInvoice(krazykat, {
      taxType: "exclusive",
      grandTotal: 10437,
      sellerGstin: MH,
      buyerGstin: MH2,
      taxableAmount: 9939.6,
      cgstAmount: 248.49,
      sgstAmount: 248.49,
    });
    expect(inv.lines[0]).toMatchObject({
      sr: 1, artNo: "101", description: "CARLOS T SHIRT", size: "22", qty: 21, rate: 130, gross: 2730, discountPercent: 12, amount: 2402.4, unit: "Pcs",
    });
    expect(inv.lines.map((l) => l.gross)).toEqual([2730, 2940, 2175, 900, 960, 510, 1080]);
    expect(inv.lines.map((l) => l.amount)).toEqual([2402.4, 2587.2, 1914, 792, 844.8, 448.8, 950.4]);
    expect(inv.isInterState).toBe(false);
    expect(inv.totals).toMatchObject({
      qty: 78,
      gross: 11295,
      lineDiscount: 1355.4,
      amount: 9939.6,
      // No flat bill discount left to show under the items.
      discount: 0,
      discountPercent: null,
      taxable: 9939.6,
      cgst: 248.49,
      sgst: 248.49,
      igst: 0,
    });
    expect(inv.taxRows).toEqual([{ rate: 5, taxable: 9939.6, cgst: 248.49, sgst: 248.49, igst: 0 }]);
  });

  it("inclusive bill: Rate and Amount are before GST, so GST is not added twice", () => {
    // ₹1,050 incl. 5% → rate 1000; 10% off → taxable 900, GST 45, total 945.
    const inv = computeRajhansInvoice(
      [{ particulars: "SHIRT", qty: 1, rate: 1050, total: 945, gstPercent: 5, discountPercent: 10 }],
      { taxType: "inclusive", grandTotal: 945, sellerGstin: MH, buyerGstin: MH },
    );
    expect(inv.lines[0]).toMatchObject({ rate: 1000, gross: 1000, discountPercent: 10, amount: 900 });
    expect(inv.totals).toMatchObject({ amount: 900, discount: 0, taxable: 900, cgst: 22.5, sgst: 22.5 });
  });

  it("a flat bill discount is shown under the items; other state is IGST", () => {
    const inv = computeRajhansInvoice(
      [{ particulars: "PANT", qty: 2, rate: 500, total: 1050, gstPercent: 5 }],
      { taxType: "exclusive", grandTotal: 945, sellerGstin: MH, buyerGstin: "24ABCDE1234F1Z5", taxableAmount: 900, igstAmount: 45 },
    );
    expect(inv.isInterState).toBe(true);
    expect(inv.lines[0]).toMatchObject({ discountPercent: 0, amount: 1000 });
    expect(inv.totals).toMatchObject({ amount: 1000, discount: 100, discountPercent: "10", taxable: 900, igst: 45, cgst: 0, sgst: 0 });
    expect(inv.taxRows[0]).toMatchObject({ rate: 5, taxable: 900, igst: 45 });
  });

  it("no discount and no GST: no discount line, no tax rows", () => {
    const inv = computeRajhansInvoice([{ particulars: "CAP", qty: 2, rate: 100, total: 200, gstPercent: 0 }], {
      taxType: "no_gst",
      grandTotal: 200,
    });
    expect(inv.totals).toMatchObject({ amount: 200, discount: 0, discountPercent: null });
    expect(inv.taxRows).toEqual([]);
  });
});

describe("Rajhans A4 text", () => {
  it("description with colour once; ART No. from Style", () => {
    expect(rajhansDescription({ particulars: "CARLOS T SHIRT", color: "" })).toBe("CARLOS T SHIRT");
    expect(rajhansDescription({ particulars: "SCHOOL SHIRT", color: "WHITE" })).toBe("SCHOOL SHIRT WHITE");
    expect(rajhansDescription({ particulars: "SCHOOL SHIRT WHITE H/S", color: "WHITE" })).toBe("SCHOOL SHIRT WHITE H/S");
    expect(rajhansArtNo({ style: " 101 ", particulars: "CARLOS T SHIRT" })).toBe("101");
    expect(rajhansArtNo({ style: "", particulars: "CARLOS" })).toBe("");
    expect(rajhansArtNo({ style: "CARLOS", particulars: "carlos" })).toBe("");
  });

  it("discount percent, total unit and Tally date", () => {
    expect(rajhansDiscountPercent(11295, 1355.4)).toBe("12");
    expect(rajhansDiscountPercent(1000, 125)).toBe("12.5");
    expect(rajhansDiscountPercent(1000, 0)).toBeNull();
    expect(rajhansTotalQtyUnit([{ unit: "Pcs" }, { unit: "Pcs" }])).toBe("Pcs");
    expect(rajhansTotalQtyUnit([{ unit: "Pcs" }, { unit: "Set" }])).toBe("");
    expect(rajhansDate(new Date(2026, 11, 1))).toBe("1-Dec-26");
    expect(rajhansDate(null)).toBe("");
  });

  it("Udyam No. typed in the address moves after the GSTIN", () => {
    expect(
      rajhansSplitUdyam("ARIHANT DARSHAN,OPP SHIV SHENA OFFICE,KOLSEWADI,KALYAN (EAST). UDYAM NO : UDYAM-MH-33-0851058"),
    ).toEqual({ address: "ARIHANT DARSHAN,OPP SHIV SHENA OFFICE,KOLSEWADI,KALYAN (EAST)", udyam: "UDYAM-MH-33-0851058" });
    expect(rajhansSplitUdyam("SHOP 4, Udyam Reg. No. udyam-mh-33-0851058, KALYAN")).toEqual({
      address: "SHOP 4, KALYAN",
      udyam: "UDYAM-MH-33-0851058",
    });
    expect(rajhansSplitUdyam("SHOP 4\nUDYAM-MH-33-0851058")).toEqual({ address: "SHOP 4", udyam: "UDYAM-MH-33-0851058" });
    expect(rajhansSplitUdyam("SHOP 4, KALYAN")).toEqual({ address: "SHOP 4, KALYAN", udyam: "" });
    expect(rajhansSplitUdyam(undefined)).toEqual({ address: "", udyam: "" });
  });

  it("Disc % text", () => {
    expect(rajhansDiscText(12)).toBe("12");
    expect(rajhansDiscText(12.345)).toBe("12.35");
    expect(rajhansDiscText(0)).toBe("");
  });

  it("amount in words, Tally style", () => {
    expect(rajhansAmountInWords(10437)).toBe("INR Ten Thousand Four Hundred Thirty Seven Only");
    expect(rajhansAmountInWords(164440.5)).toBe("INR One Lakh Sixty Four Thousand Four Hundred Forty and Fifty paise Only");
    expect(rajhansAmountInWords(-500)).toBe("INR Minus Five Hundred Only");
  });

  it("longer descriptions take more row height", () => {
    expect(estimateRajhansRowMm("SHORT")).toBeCloseTo(5);
    expect(estimateRajhansRowMm("X".repeat(90))).toBeGreaterThan(estimateRajhansRowMm("X".repeat(30)));
  });
});

describe("Rajhans A4 description typed in the Sale Bill Qty window", () => {
  it("splits 'PRODUCT — description' into the name and the line under it", () => {
    expect(rajhansSplitNote("SHIRT-TEST-2 — DESIGN 45, BLUE CHECK")).toEqual({ name: "SHIRT-TEST-2", note: "DESIGN 45, BLUE CHECK" });
    expect(rajhansSplitNote("CARLOS T SHIRT")).toEqual({ name: "CARLOS T SHIRT", note: "" });
    expect(rajhansSplitNote("")).toEqual({ name: "", note: "" });
  });

  it("prints the typed size and description on the line; colour stays with the name; ART No. still matches the Style", () => {
    const inv = computeRajhansInvoice(
      [{ particulars: "101 — DESIGN 45", style: "101", color: "RED", size: "XL", hsn: "6109", qty: 1, rate: 2650, total: 2650, gstPercent: 5 }],
      { taxType: "inclusive", grandTotal: 2650 },
    );
    expect(inv.lines[0]).toMatchObject({ description: "101 RED", note: "DESIGN 45", size: "XL", artNo: "" });
  });

  it("a row with a description under it is taller", () => {
    expect(estimateRajhansRowMm("SHIRT", "DESIGN 45")).toBeGreaterThan(estimateRajhansRowMm("SHIRT"));
  });
});
