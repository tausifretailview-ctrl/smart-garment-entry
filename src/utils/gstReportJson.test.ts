import { describe, expect, it } from "vitest";
import { buildGstr3bJson, buildHsnSummaryJson, returnPeriod } from "./gstReportJson";

describe("returnPeriod", () => {
  it("uses the month or quarter when the range is one", () => {
    expect(returnPeriod("2026-11-01", "2026-11-30")).toBe("112026");
    expect(returnPeriod("2026-10-01", "2026-12-31")).toBe("122026");
  });
  it("falls back to the last month of a custom range", () => {
    expect(returnPeriod("2026-11-05", "2026-12-10")).toBe("122026");
  });
});

describe("buildGstr3bJson", () => {
  it("splits zero-rated out of 3.1(a) and puts ITC under OTH", () => {
    const json = buildGstr3bJson({
      gstin: " 27aaapl1234c1zv ",
      fromYmd: "2026-11-01",
      toYmd: "2026-11-30",
      outward: { taxable: 1000, igst: 80, cgst: 25, sgst: 25 },
      zeroRated: { taxable: 400, igst: 20 },
      itc: { igst: 10, cgst: 5.555, sgst: 5.555 },
    });
    expect(json.gstin).toBe("27AAAPL1234C1ZV");
    expect(json.ret_period).toBe("112026");
    expect(json.sup_details.osup_det).toEqual({ txval: 600, iamt: 60, camt: 25, samt: 25, csamt: 0 });
    expect(json.sup_details.osup_zero).toEqual({ txval: 400, iamt: 20, csamt: 0 });
    const oth = json.itc_elg.itc_avl.find((r) => r.ty === "OTH");
    expect(oth).toEqual({ ty: "OTH", iamt: 10, camt: 5.56, samt: 5.56, csamt: 0 });
    expect(json.itc_elg.itc_net).toEqual({ iamt: 10, camt: 5.56, samt: 5.56, csamt: 0 });
  });
});

describe("buildHsnSummaryJson", () => {
  it("writes Table 12 field names", () => {
    const json = buildHsnSummaryJson("27AAAPL1234C1ZV", "2026-11-01", "2026-11-30", [
      { hsnCode: "6109", description: "T-SHIRT", uqc: "PCS", totalQty: 3, totalValue: 315, taxableValue: 300, igst: 0, cgst: 7.5, sgst: 7.5, rate: 5 },
    ]);
    expect(json.fp).toBe("112026");
    expect(json.hsn.data[0]).toEqual({
      num: 1, hsn_sc: "6109", desc: "T-SHIRT", uqc: "PCS", qty: 3, rt: 5, txval: 300, iamt: 0, camt: 7.5, samt: 7.5, csamt: 0,
    });
  });
});
