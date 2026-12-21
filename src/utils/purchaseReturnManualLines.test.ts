import { describe, expect, it } from "vitest";
import { calculatePurchaseReturnTotals } from "./purchaseReturnDc";
import {
  emptyManualLine,
  manualLineProblem,
  manualLinesAsPrintItems,
  manualLinesForSave,
  parseManualLines,
  withManualLineTotal,
} from "./purchaseReturnManualLines";

describe("purchase return manual lines", () => {
  const scheme = withManualLineTotal({ ...emptyManualLine(18), description: "SCHEME DISCOUNT", qty: 1, rate: 1000 });

  it("counts in the return totals like a product line", () => {
    const totals = calculatePurchaseReturnTotals(
      [{ line_total: 500, gst_per: 5 }, scheme],
      "exclusive",
      0,
    );
    expect(totals).toEqual({ grossAmount: 1500, gstAmount: 205, netAmount: 1705 });
  });

  it("saves without blank rows and with GST 0 on a DC return", () => {
    const blank = emptyManualLine(18);
    const saved = manualLinesForSave([scheme, blank], true);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ description: "SCHEME DISCOUNT", gst_per: 0, line_total: 1000 });
  });

  it("reads back what was saved and builds print rows", () => {
    const back = parseManualLines(JSON.stringify(manualLinesForSave([scheme], false)));
    expect(back[0]).toMatchObject({ description: "SCHEME DISCOUNT", qty: 1, rate: 1000, gst_per: 18, line_total: 1000 });
    expect(manualLinesAsPrintItems(back)[0]).toMatchObject({ product_name: "SCHEME DISCOUNT", pur_price: 1000, line_total: 1000 });
    expect(parseManualLines(null)).toEqual([]);
  });

  it("asks for a name and a rate", () => {
    expect(manualLineProblem({ ...scheme, description: "" }, 0)).toMatch(/name/);
    expect(manualLineProblem(withManualLineTotal({ ...scheme, rate: 0 }), 0)).toMatch(/rate/);
    expect(manualLineProblem(scheme, 0)).toBeNull();
  });
});
