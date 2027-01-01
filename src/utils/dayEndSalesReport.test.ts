import { describe, expect, it } from "vitest";
import { aggregateCashTallyDrawerFlows } from "@/utils/cashTallyExpectedDrawer";
import {
  buildDayEndReport,
  dayEndReportHtml,
  gridTable,
  dayEndStamp,
  dayEndTitleDate,
  financialYearStart,
  istYmd,
  type DayEndBill,
  type DayEndInput,
} from "@/utils/dayEndSalesReport";

const bill = (over: Partial<DayEndBill>): DayEndBill => ({
  id: "s1",
  number: "POS/1",
  at: "2026-11-29T06:00:00.000Z",
  cashier: "prcman",
  counter: "",
  customer: "Walk-in",
  saleType: "pos",
  cash: 0,
  card: 0,
  upi: 0,
  credit: 0,
  total: 0,
  srAdjust: 0,
  ...over,
});

const flows = (over: Partial<Parameters<typeof aggregateCashTallyDrawerFlows>[0]> = {}) =>
  aggregateCashTallyDrawerFlows({ sales: [], vouchers: [], advances: [], saleReturns: [], advanceRefunds: [], ...over });

function input(over: Partial<DayEndInput> = {}): DayEndInput {
  return {
    shopName: "Patel R Choice",
    branchCode: "PRCM",
    gstin: "",
    date: "2026-11-29",
    printedAt: new Date("2026-11-30T08:57:00.000Z"),
    dayBegin: { by: "prcman", at: "2026-11-28T16:17:00.000Z" },
    dayEnd: { by: "prcman", at: "2026-11-29T16:39:00.000Z" },
    bills: [
      bill({ id: "a", cash: 1030, total: 1030 }),
      bill({ id: "b", card: 6952, total: 6952 }),
      bill({ id: "c", upi: 14996, total: 14996 }),
    ],
    returns: [],
    flows: flows(),
    vouchers: [],
    lines: [
      { saleId: "a", ymd: "2026-11-29", category: "Cloths/Garments", net: 1030, roundOff: 0, qty: 2 },
      { saleId: "b", ymd: "2026-11-29", category: "Cloths/Garments", net: 6952, roundOff: 0, qty: 3 },
      { saleId: "c", ymd: "2026-11-29", category: "Cloths/Garments", net: 14996.2, roundOff: -0.2, qty: 4 },
      { saleId: "old", ymd: "2026-11-10", category: "", net: 9600, roundOff: 0, qty: 1 },
      { saleId: "older", ymd: "2026-10-05", category: "Cloths/Garments", net: 5000, roundOff: 0, qty: 1 },
    ],
    periodReturns: [{ ymd: "2026-11-12", amount: 500 }],
    drawer: null,
    ...over,
  };
}

describe("dates", () => {
  it("financial year starts on 1 April", () => {
    expect(financialYearStart("2026-11-29")).toBe("2026-04-01");
    expect(financialYearStart("2027-02-03")).toBe("2026-04-01");
    expect(financialYearStart("2026-04-01")).toBe("2026-04-01");
  });
  it("India day of a time", () => {
    expect(istYmd("2026-11-28T19:00:00.000Z")).toBe("2026-11-29");
    expect(istYmd("2026-11-29")).toBe("2026-11-29");
  });
  it("prints dates like the old software", () => {
    expect(dayEndTitleDate("2026-11-29")).toBe("29-Nov-26");
    expect(dayEndStamp("2026-11-28T16:17:00.000Z")).toBe("28-11-26 09:47 PM");
  });
});

describe("buildDayEndReport", () => {
  it("sums the payment modes by counter / cashier", () => {
    const r = buildDayEndReport(input());
    expect(r.cashiers).toHaveLength(1);
    expect(r.cashiers[0].label).toBe("PRCM: prcman");
    expect(r.cashierTotal).toMatchObject({ cash: 1030, card: 6952, upi: 14996, total: 22978, bills: 3 });
    expect(r.paymentNet.total).toBe(22978);
  });

  it("fills the branch row from bills and returns", () => {
    const r = buildDayEndReport(
      input({
        bills: [bill({ cash: 1000, total: 1000, srAdjust: 200 }), bill({ id: "w", saleType: "invoice", credit: 3000, total: 3000 })],
        returns: [
          { number: "SR/1", at: "", customer: "", refundType: "credit_note", mode: "cash", amount: 400 },
          { number: "SR/2", at: "", customer: "", refundType: "cash_refund", mode: "cash", amount: 150 },
          { number: "SR/3", at: "", customer: "", refundType: "cash_refund", mode: "upi", amount: 50 },
        ],
      }),
    );
    expect(r.branch).toMatchObject({
      crNotePrev: 200,
      crNoteToday: 400,
      saleRetCash: 150,
      saleRetOther: 50,
      returnTotal: 600,
      posTotal: 1000,
      crWSale: 3000,
      netSales: 3400,
    });
  });

  it("builds the category block for the day, month and year", () => {
    const r = buildDayEndReport(input());
    const cloth = r.categories.find((c) => c.name === "CLOTHS/GARMENTS")!;
    expect(cloth.day).toBe(22978.4);
    expect(cloth.dayPct).toBe(100);
    expect(cloth.month).toBe(22978.4);
    expect(cloth.year).toBe(27978.4);
    const misc = r.categories.find((c) => c.name === "MISC CAT. ITEMS")!;
    expect(misc.month).toBe(9600);
    expect(r.roundOff.day).toBe(-0.2);
    expect(r.categoryTotal.day + r.roundOff.day).toBeCloseTo(22978.2);
    expect(r.footFalls).toEqual({ day: 3, month: 4 });
  });

  it("works out month to date and year to date", () => {
    const [month, year] = buildDayEndReport(input()).periods;
    expect(month).toMatchObject({ bills: 4, sales: 32578.2, saleReturn: 500, net: 32078.2, days: 20 });
    expect(month.avgAmtPerBill).toBe(8144.55);
    expect(year).toMatchObject({ bills: 5, sales: 37578.2, days: 56 });
  });

  it("prints the old layout, and the bill list only in the detailed one", () => {
    const r = buildDayEndReport(input());
    const summary = dayEndReportHtml(r, { detailed: false });
    for (const text of ["Day-End Sales Report for 29-Nov-26 For Category-Wise", "Mc:Csh/Pmt", "*Bills= 3", "Net Total :", "Category Name", "Foot Falls :", "Month to Date", "Clerk / Supervisor", "Branch Manager", "Auditor"]) {
      expect(summary).toContain(text);
    }
    expect(summary).not.toContain("Bills of the day");
    expect(dayEndReportHtml(r, { detailed: true })).toContain("Bills of the day (3)");
  });

  it("shows a sale return adjusted on a bill as Cr.Note Adj, not as credit", () => {
    // PRCM 17 Dec: 10,663 bill paid 9,664 by UPI and 999 by an adjusted sale return.
    const r = buildDayEndReport(input({ bills: [bill({ upi: 9664, total: 10663, srAdjust: 999 })] }));
    expect(r.cashierTotal.srAdjust).toBe(999);
    expect(r.cashierTotal.credit).toBe(0);
    const html = dayEndReportHtml(r, { detailed: false });
    expect(html).toContain("Cr.Note<br>Adj");
    expect(html).not.toContain("Udhaar");
    expect(html).not.toContain('<th class="n">Credit</th>');
  });

  it("leaves out columns that are 0 all through, keeps the rest, and draws grid lines", () => {
    const r = buildDayEndReport(input());
    expect(r.branch.crWSale).toBe(0);
    const html = dayEndReportHtml(r, { detailed: false });
    expect(html).not.toContain("Cr/W.Sale");
    expect(html).toContain("POS Total");
    expect(html).toContain("th,td{border:1px solid");
    expect(gridTable("x", ["A", "B", "C"], [["<td>a</td>", '<td class="n">0.00</td>', '<td class="n">5.00</td>']], [])).toBe(
      '<table class="x"><thead><tr><th>A</th><th class="n">C</th></tr></thead><tbody><tr><td>a</td><td class="n">5.00</td></tr></tbody></table>',
    );
    // No rows at all: keep every column so the empty table still has its headings.
    expect(gridTable("x", ["A", "B"], [], [], "None.")).toContain('<th class="n">B</th>');
  });

  it("shows the Credit column only for bills really left unpaid", () => {
    const r = buildDayEndReport(input({ bills: [bill({ id: "w", saleType: "invoice", credit: 3000, total: 3000 })] }));
    const html = dayEndReportHtml(r, { detailed: false });
    expect(html).toContain('<th class="n">Credit</th>');
    expect(html).not.toContain("Cr.Note<br>Adj");
  });

  it("shows redeemed points (₹) as a column after UPI, no points issued, hidden on a day with none", () => {
    const withPts = input({
      bills: [
        bill({ id: "a", cash: 1030, total: 1030, pointsIssued: 100 }),
        bill({ id: "b", upi: 900, total: 900, pointsIssued: 50, pointsRedeemed: 200, pointsValue: 100 }),
      ],
    });
    const r = buildDayEndReport(withPts);
    expect(r.points).toEqual({ issued: 150, issuedBills: 2, redeemed: 200, redeemedBills: 1, redeemedValue: 100 });
    expect(r.cashierTotal.points).toBe(100);
    expect(r.paymentNet.points).toBe(100);
    // Points are already off the bill: they do not add to the totals.
    expect(r.cashierTotal.total).toBe(1930);
    expect(r.paymentNet.total).toBe(1930);
    const html = dayEndReportHtml(r, { detailed: false });
    expect(html).not.toContain("Loyalty Points");
    expect(html).not.toContain("Issued");
    expect(html).toContain("UPI<br>(QR)</th><th class=\"n\">Redeem<br>Points (₹)</th>");
    expect(html).toContain(">100.00<");
    const det = dayEndReportHtml(r, { detailed: true });
    expect(det).toContain("Pts<br>Redeemed");
    expect(det).not.toContain("Pts<br>Issued");

    const none = dayEndReportHtml(buildDayEndReport(input()), { detailed: true });
    expect(none).not.toContain("Redeem");
    expect(none).not.toContain("Pts<br>Issued");
  });
});
