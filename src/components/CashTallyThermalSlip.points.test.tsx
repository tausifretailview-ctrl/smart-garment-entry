/** @vitest-environment jsdom */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CashTallyThermalSlip } from "./CashTallyThermalSlip";
import type { CashTallySlipData } from "@/utils/cashTallySlip";

const base: CashTallySlipData = {
  businessName: "Shop", receiptNo: 1, branch: "B", date: "2026-12-10", user: "u", machine: "", cashier: "c",
  narration: "", depositedAt: "2026-12-10T14:00:00Z", notes: {}, coins: 0, cash: 0, card: 0, upi: 0,
  sale: null, saleReturn: null, discount: null, pointsRedeemed: null, difference: null,
};

describe("thermal slip: Account Tally points check", () => {
  it("prints the points redeemed figure when given", () => {
    const html = renderToStaticMarkup(<CashTallyThermalSlip data={{ ...base, pointsCheck: 1100 }} />);
    expect(html).toContain("POINTS REDEEMED");
    expect(html).toContain("1100");
  });
  it("prints points used but not points issued on the day's bills", () => {
    const html = renderToStaticMarkup(
      <CashTallyThermalSlip data={{ ...base, dayPoints: { issued: 250, issuedBills: 3, redeemed: 1100, redeemedBills: 2 } }} />,
    );
    expect(html).not.toContain("ISSUED");
    expect(html).not.toContain("250 pts");
    expect(html).toContain("POINTS USED (2)");
    expect(html).toContain("1100 pts");
  });
  it("leaves it out when CRM points are off", () => {
    expect(renderToStaticMarkup(<CashTallyThermalSlip data={base} />)).not.toContain("POINTS");
  });
  it("prints the S/R adjust figure when given", () => {
    const html = renderToStaticMarkup(<CashTallyThermalSlip data={{ ...base, srAdjustCheck: 3717 }} />);
    expect(html).toContain("S/R ADJUST");
    expect(html).toContain("3717.00");
  });
  it("leaves S/R adjust out when not given", () => {
    expect(renderToStaticMarkup(<CashTallyThermalSlip data={base} />)).not.toContain("S/R ADJUST");
  });
  it("sale summary shows S/R adjust (not sale return issued) and S/R refund only when paid back", () => {
    const data = { ...base, sale: 36503, discount: 0, saleReturn: { amount: 2878, count: 2 }, pointsRedeemed: { amount: 600, bills: 1 } };
    const html = renderToStaticMarkup(<CashTallyThermalSlip data={data} />);
    expect(html).toContain("Less: S/R adjust (2 bills)");
    expect(html).not.toContain("Sale return");
    expect(html).not.toContain("S/R refund");
    expect(renderToStaticMarkup(<CashTallyThermalSlip data={{ ...data, saleReturnRefund: 500 }} />)).toContain("Less: S/R refund");
  });
});

describe("thermal slip: zero lines left off", () => {
  it("does not print Discount, S/R adjust, Card, 0-count notes or zero checks", () => {
    const data: CashTallySlipData = {
      ...base, sale: 5000, discount: 0, saleReturn: { amount: 0, count: 0 }, pointsRedeemed: { amount: 0, bills: 0 },
      cash: 5500, card: 0, upi: 0, notes: { 500: 11, 100: 0 }, coins: 0,
      received: { cash: 5000, card: 0, upi: 0, bank: 0, credit: 0 },
      pointsCheck: 0, srAdjustCheck: 0, dayPoints: { issued: 200, issuedBills: 4, redeemed: 0, redeemedBills: 0 },
      difference: 500, openingCash: 0,
    };
    const html = renderToStaticMarkup(<CashTallyThermalSlip data={data} />);
    for (const id of ["discount", "sale-return", "card", "upi", "points-used", "points-check", "sr-adjust-check", "opening"]) {
      expect(html).not.toContain(`data-slip-line="${id}"`);
    }
    expect(html).toContain('data-slip-line="cash"');
    expect(html).not.toContain("POINTS");
    expect(html).toContain("5500.00");
    expect(html).not.toContain("100 x");
    expect(html).toContain('data-slip-line="net-sale"');
    expect(html).toContain('data-slip-line="counted"');
  });
});
