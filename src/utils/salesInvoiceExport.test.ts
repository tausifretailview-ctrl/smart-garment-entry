import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { billGstForExport, buildSalesExportRow, salesExportTotalRow } from "./salesInvoiceExport";

const OWN = "27AAAAA0000A1Z5"; // Maharashtra
const opts = { businessGstin: OWN };

describe("billGstForExport", () => {
  it("Sales Invoice exclusive bill: line_total has GST in it, split CGST/SGST", () => {
    // 10 x 1,000 + 5% = 10,500 saved as line_total
    const g = billGstForExport({ sale_type: "invoice", tax_type: "exclusive" }, [
      { sale_id: "a", line_total: 10500, discount_share: 0, gst_percent: 5 },
    ], opts);
    expect(g.taxable).toBe(10000);
    expect(g.gst).toBe(500);
    expect(g.cgst).toBe(250);
    expect(g.sgst).toBe(250);
    expect(g.igst).toBe(0);
    expect(g.rates).toBe("5%");
  });

  it("inclusive bill with bill discount, other state customer is IGST", () => {
    const g = billGstForExport({ sale_type: "pos", tax_type: "inclusive", customerGstin: "24BBBBB0000B1Z5" }, [
      { sale_id: "a", line_total: 1100, discount_share: 50, gst_percent: 5 },
      { sale_id: "a", line_total: 1180, discount_share: 0, gst_percent: 18 },
    ], opts);
    expect(g.taxable).toBe(2000);
    expect(g.igst).toBe(230);
    expect(g.cgst).toBe(0);
    expect(g.rates).toBe("5%, 18%");
  });

  it("DC lines carry no GST", () => {
    const g = billGstForExport({ sale_type: "invoice", tax_type: "inclusive" }, [
      { sale_id: "a", line_total: 500, gst_percent: 5, is_dc_item: true },
    ], opts);
    expect(g).toMatchObject({ taxable: 500, gst: 0, rates: "" });
  });
});

describe("buildSalesExportRow + total", () => {
  it("adds GST, other charges, round off columns and a total without cancelled bills", () => {
    const base = {
      lines: [{ sale_id: "a", line_total: 10500, discount_share: 0, gst_percent: 5 }],
      extras: { other_charges: 200, round_off: -0.4 },
      balance: 10699.6,
      creditNoteAdj: 0,
      paymentStatus: "Not Paid",
      formattedDate: "17/12/2026",
      businessGstin: OWN,
    };
    const inv = { sale_number: "INV/1", sale_type: "invoice", tax_type: "exclusive", gross_amount: 10500, net_amount: 10699.6, total_qty: 10 };
    const row = buildSalesExportRow({ ...base, inv, cancelled: false });
    expect(row["Taxable Amount"]).toBe(10000);
    expect(row["Total GST"]).toBe(500);
    expect(row["Other Charges"]).toBe(200);
    expect(row["Round Off"]).toBe(-0.4);
    expect(row["Tax Type"]).toBe("Exclusive");
    const cancelled = buildSalesExportRow({ ...base, inv: { ...inv, sale_number: "INV/2" }, cancelled: true });
    const total = salesExportTotalRow([row, cancelled]);
    expect(total["Net Amount"]).toBe(10699.6);
    expect(total["Total GST"]).toBe(500);
  });
});
