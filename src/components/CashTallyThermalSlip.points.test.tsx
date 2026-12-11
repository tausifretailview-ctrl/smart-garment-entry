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
  it("leaves it out when CRM points are off", () => {
    expect(renderToStaticMarkup(<CashTallyThermalSlip data={base} />)).not.toContain("POINTS REDEEMED");
  });
  it("prints the S/R adjust figure when given", () => {
    const html = renderToStaticMarkup(<CashTallyThermalSlip data={{ ...base, srAdjustCheck: 3717 }} />);
    expect(html).toContain("S/R ADJUST");
    expect(html).toContain("3717.00");
  });
  it("leaves S/R adjust out when not given", () => {
    expect(renderToStaticMarkup(<CashTallyThermalSlip data={base} />)).not.toContain("S/R ADJUST");
  });
});
