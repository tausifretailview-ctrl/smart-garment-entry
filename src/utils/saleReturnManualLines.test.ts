import { describe, expect, it } from "vitest";
import {
  emptyManualLine,
  manualLineProblem,
  parseManualLines,
  saleReturnManualLinesAsItems,
  saleReturnManualLinesForSave,
  saleReturnManualLinesForTotals,
  withManualLineTotal,
} from "./saleReturnManualLines";

describe("sale return manual lines", () => {
  const scheme = withManualLineTotal({ ...emptyManualLine(5), description: "SCHEME DISCOUNT", qty: 1, rate: 1050 });
  const blank = emptyManualLine(5);

  it("gives totals rows for filled lines only", () => {
    expect(saleReturnManualLinesForTotals([scheme, blank])).toEqual([{ lineTotal: 1050, gstPercent: 5 }]);
  });

  it("saves filled lines and reads them back", () => {
    const saved = saleReturnManualLinesForSave([scheme, blank]);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ description: "SCHEME DISCOUNT", qty: 1, rate: 1050, gst_per: 5, line_total: 1050, hsn_code: null });
    const back = parseManualLines(JSON.stringify(saved));
    expect(back[0]).toMatchObject({ description: "SCHEME DISCOUNT", line_total: 1050, gst_per: 5 });
  });

  it("prints as return items after the product rows", () => {
    const [row] = saleReturnManualLinesAsItems([scheme]);
    expect(row).toMatchObject({ product_name: "SCHEME DISCOUNT", quantity: 1, unit_price: 1050, gst_percent: 5, line_total: 1050, size: "" });
  });

  it("asks for a name and rate", () => {
    expect(manualLineProblem({ ...scheme, description: "" }, 0)).toMatch(/name/);
    expect(manualLineProblem(withManualLineTotal({ ...scheme, sale_rate: 0 }), 0)).toMatch(/rate/);
    expect(manualLineProblem(scheme, 0)).toBeNull();
  });
});

describe("sale return manual lines: MRP, Sale Rate, Disc %", () => {
  const line = withManualLineTotal({ ...emptyManualLine(5), description: "OLD ARTICLE 1234", qty: 2, sale_rate: 500, disc_per: 10, mrp: 699 });

  it("takes the discount off the sale rate", () => {
    expect(line.rate).toBe(450);
    expect(line.line_total).toBe(900);
    expect(saleReturnManualLinesForTotals([line])).toEqual([{ lineTotal: 900, gstPercent: 5 }]);
  });

  it("saves and reads back MRP, sale rate and Disc %", () => {
    const saved = saleReturnManualLinesForSave([line]);
    expect(saved[0]).toMatchObject({ rate: 450, sale_rate: 500, disc_per: 10, mrp: 699, line_total: 900 });
    const [back] = parseManualLines(saved);
    expect(back).toMatchObject({ rate: 450, sale_rate: 500, disc_per: 10, mrp: 699, line_total: 900 });
  });

  it("reads an older line (no sale rate) as sale rate = rate, no discount", () => {
    const [old] = parseManualLines([{ description: "SCHEME", qty: 1, rate: 300, gst_per: 5, line_total: 300 }]);
    expect(old).toMatchObject({ sale_rate: 300, disc_per: 0, rate: 300 });
    expect(old.mrp).toBeUndefined();
  });

  it("prints MRP and the discount on the credit note row", () => {
    const [row] = saleReturnManualLinesAsItems([line]);
    expect(row).toMatchObject({ unit_price: 450, mrp: 699, price_before_discount: 500, discount_percent: 10, line_total: 900 });
  });
});
