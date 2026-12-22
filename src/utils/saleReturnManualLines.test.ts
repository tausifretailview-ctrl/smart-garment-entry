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
    expect(manualLineProblem(withManualLineTotal({ ...scheme, rate: 0 }), 0)).toMatch(/rate/);
    expect(manualLineProblem(scheme, 0)).toBeNull();
  });
});
