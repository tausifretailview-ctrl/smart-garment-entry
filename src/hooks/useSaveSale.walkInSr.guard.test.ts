import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * PATEL R CHOICE PRCM, POS/26-27/136: a walk-in bill with a mobile, S/R ₹799 typed by hand,
 * ₹100 cash. With customer points on, the mobile's customer is linked only inside the save,
 * so the S/R was sent to that customer's credit notes (none), was dropped from the bill and
 * the bill stayed "partial" with ₹799 due. Such a bill keeps its S/R on the row like any walk-in.
 */
const hook = readFileSync(join(process.cwd(), "src/hooks/useSaveSale.tsx"), "utf8");

describe("walk-in S/R when the customer is linked at save", () => {
  it("linking a customer at save marks the bill's S/R as stored on the bill", () => {
    const fn = hook.slice(hook.indexOf("async function attachSaleCustomerMasterId"), hook.indexOf("async function attachMissingCrmPointsPrint"));
    expect(fn.match(/srStoredOnBill: true/g)?.length).toBe(2);
  });

  it("new and held bills write the S/R on the row for such a bill", () => {
    expect(hook).toMatch(/saleType === "pos" && saleData\.customerId && !saleData\.srStoredOnBill\s*\?\s*0/);
    expect(hook).toMatch(/saleData\.customerId && !saleData\.srStoredOnBill \? 0 : saleData\.saleReturnAdjust/);
  });

  it("the customer's credit notes are never used for that S/R", () => {
    const calls = hook.match(/applyPosBillCredit\(\{\s*customerId: [^,]+,/g) || [];
    expect(calls.length).toBe(3);
    for (const c of calls) expect(c).toContain("saleData.srStoredOnBill ? null : saleData.customerId");
    expect(hook).toMatch(/planPosUpdateCredit\(\{[\s\S]{0,200}customerId: saleData\.srStoredOnBill \? null : saleData\.customerId/);
  });
});
