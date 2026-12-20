// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { makeInvoiceCloneFilter } from "@/utils/invoiceElementToPdf";
import { msUntilIdle } from "@/utils/waitForInputIdle";

describe("WhatsApp PDF clones only the invoice (POS freeze, Jai Bhavani / Asha)", () => {
  it("keeps the invoice, its parents and page styles; skips the rest of the POS", () => {
    document.head.innerHTML = '<style id="s">.x{}</style><link id="l" rel="stylesheet" href="a.css">';
    document.body.innerHTML = `
      <div id="app"><div id="cart"><table><tr><td id="cell">item</td></tr></table></div>
        <style id="bodyStyle">.y{}</style>
        <div id="offscreen"><div id="bill"><p id="line">Bill</p><img id="logo"></div><div id="sib"></div></div>
      </div>
      <div id="cachedTab"><div id="bigTable"></div></div>`;
    const bill = document.getElementById("bill")!;
    const skip = makeInvoiceCloneFilter(bill);
    const $ = (id: string) => document.getElementById(id)!;
    for (const id of ["app", "offscreen", "bill", "line", "logo", "s", "l", "bodyStyle"]) {
      expect(skip($(id)), id).toBe(false);
    }
    expect(skip(document.head)).toBe(false);
    for (const id of ["cart", "cell", "sib", "cachedTab", "bigTable"]) {
      expect(skip($(id)), id).toBe(true);
    }
  });
});

describe("msUntilIdle", () => {
  it("waits for the quiet gap after the last key, but never past the cap", () => {
    expect(msUntilIdle(10_000, 9_500, 9_000, 1_200, 12_000)).toBe(700);
    expect(msUntilIdle(10_000, 8_000, 9_000, 1_200, 12_000)).toBe(0);
    expect(msUntilIdle(21_000, 20_900, 9_000, 1_200, 12_000)).toBe(0);
    expect(msUntilIdle(20_500, 20_400, 9_000, 1_200, 12_000)).toBe(500);
  });
});
