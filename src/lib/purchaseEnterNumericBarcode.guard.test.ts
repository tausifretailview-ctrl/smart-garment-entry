/**
 * Purchase Bill (Dec 2026, Lovable review): Enter on a typed 5-7 digit barcode (12345) took the
 * short-code path and added the highlighted row of the old search list (12340), and the scan timer
 * then added the right item too. 5+ digit codes must go to the exact barcode lookup instead.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const src = readFileSync(join(root, "src/pages/PurchaseEntry.tsx"), "utf8");

describe("Purchase Bill Enter on a numeric barcode", () => {
  it("short-code path skips scan-shaped (5+ digit) codes in both search boxes", () => {
    const guarded = src.match(
      /isShortNumericProductCode\(typedCode\) &&\s*!looksLikePurchaseBarcodeScan\(typedCode\) &&/g,
    );
    expect(guarded?.length).toBe(2);
    expect(src.match(/isShortNumericProductCode\(typedCode\)/g)?.length).toBe(2);
  });

  it("Enter skips a barcode the typing-pause lookup is already adding (no double line)", () => {
    expect(src.match(/if \(barcodeTimerResolvingRef\.current === typedCode\) return;/g)?.length).toBe(2);
    expect(src).toMatch(/barcodeTimerResolvingRef\.current = barcode;/);
  });
});
