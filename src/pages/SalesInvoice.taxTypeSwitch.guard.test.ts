import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Sale Bill Inclusive ↔ Exclusive check (Tausif, 1 Jan 2027).
 * 1. A saved bill switched 999 inclusive → 1,048.95 exclusive kept its saved round off 0, so
 *    the bill saved Round 0 with Net 1,049 (lines + round ≠ net; ₹1 off in rare cases).
 * 2. Exclusive bills with a bill discount saved each line's net_after_discount as
 *    line total (with GST) − discount share (before GST): 1,050 − 100 = 950 instead of 945,
 *    which a sale return of that line then credited.
 */
const src = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "SalesInvoice.tsx"), "utf8");

describe("Sale Bill tax type switch", () => {
  it("re-works the round off on edit once the saved one no longer makes a whole total", () => {
    expect(src).not.toMatch(/if \(editingInvoiceId \|\| isInitializingEditRef\.current\) return;\s*\/\/ User typed a manual round-off/);
    expect(src).toMatch(/const withSavedRound = netBeforeRoundOff \+ roundOff;/);
  });

  it("takes GST on the bill discount share off exclusive lines' net_after_discount", () => {
    expect(src.match(/itemGross - billDiscountShareWithGst\(discountShare, item\.gstPercent\) \+ roundOffShare/g)?.length).toBe(2);
    expect(src).toMatch(/taxType === "exclusive" \? share \* \(1 \+ \(Number\(gstPercent\) \|\| 0\) \/ 100\) : share/);
  });
});

describe("worked example (same formulas as the page)", () => {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  it("2 × ₹1,000 @5%, 10% bill discount", () => {
    const gross = 2000, flat = 200;
    // Inclusive: GST inside.
    const inclNet = gross - flat;
    expect(inclNet).toBe(1800);
    expect(r2(1800 - 1800 / 1.05)).toBe(85.71);
    // Exclusive: GST on the value after the bill discount.
    const lineTotal = 1050, share = 100;
    const exclNet = gross - flat + r2((gross - flat) * 0.05);
    expect(exclNet).toBe(1890);
    const lineNet = lineTotal - share * 1.05;
    expect(lineNet * 2).toBe(exclNet);
  });
});
