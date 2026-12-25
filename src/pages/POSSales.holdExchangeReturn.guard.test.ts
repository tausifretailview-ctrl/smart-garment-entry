import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * VELVET POS/26-27/4441 + SR/26-27/466 (25 Dec 2026): a bill with a same-bill exchange return
 * was put aside and opened again (Hold / resume, or a tab switch restoring the cart). The list
 * of this bill's exchange returns lived only in memory, so after resume the save did not tie
 * the return to the bill ("Exchange Credit Pending" in Sale Returns) and, with a customer
 * picked, the S/R was asked of that customer's credit notes (none): bill Partial, S/R as balance.
 */
const pos = readFileSync(join(process.cwd(), "src/pages/POSSales.tsx"), "utf8");
const hook = readFileSync(join(process.cwd(), "src/hooks/useSaveSale.tsx"), "utf8");

describe("same-bill exchange returns survive Hold / resume and cart restore", () => {
  it("Hold sends this bill's exchange returns with the cart", () => {
    const hold = pos.slice(pos.indexOf("const result = await holdSale(") - 600, pos.indexOf("const result = await holdSale("));
    expect(hold).toContain("sameBillExchangeReturnIds: [...sameBillExchangeReturnIdsRef.current]");
    expect(hold).toContain("sameBillReturnGross,");
  });

  it("the held cart keeps them", () => {
    const holdFn = hook.slice(hook.indexOf("const holdSale = async ("), hook.indexOf("const resumeHeldSale = async ("));
    expect(holdFn).toMatch(/const holdData = \{[\s\S]{0,500}sameBillExchangeReturnIds: saleData\.sameBillExchangeReturnIds/);
  });

  it("resume and the tab-switch cart restore put them back", () => {
    expect(pos).toMatch(/loadHeldCart\(holdData[^\n]*\);\s*restoreSameBillExchangeReturns\(holdData/);
    expect(pos).toMatch(/setSameBillReturnGross\(Number\(saved\.sameBillReturnGross\) \|\| 0\);\s*\}\s*restoreSameBillExchangeReturns\(saved\);/);
    expect(pos).toContain("sameBillExchangeReturnIds: sameBillReturnGross > 0.005 ? [...sameBillExchangeReturnIdsRef.current] : undefined");
  });

  it("restoring fills the list before the return value, so the clear-on-zero effect keeps it", () => {
    const fn = pos.slice(pos.indexOf("const restoreSameBillExchangeReturns ="), pos.indexOf("const restoreSameBillExchangeReturns =") + 700);
    expect(fn.indexOf("sameBillExchangeReturnIdsRef.current = ids")).toBeGreaterThan(0);
    expect(fn.indexOf("sameBillExchangeReturnIdsRef.current = ids")).toBeLessThan(fn.indexOf("setSameBillReturnGross(gross)"));
  });
});
