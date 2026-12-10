// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isInvoiceDomLoading } from "./printReady";

const el = (html: string, attrs: Record<string, string> = {}) => {
  const d = document.createElement("div");
  for (const [k, v] of Object.entries(attrs)) d.setAttribute(k, v);
  d.innerHTML = html;
  return d;
};

describe("isInvoiceDomLoading", () => {
  it("is true for InvoiceWrapper's Loading... placeholder (the blank WhatsApp PDF)", () => {
    expect(isInvoiceDomLoading(el("Loading...", { "data-invoice-loading": "true" }))).toBe(true);
    expect(isInvoiceDomLoading(el('<div data-invoice-loading="true">Loading...</div>'))).toBe(true);
    expect(isInvoiceDomLoading(el("Loading..."))).toBe(true);
    expect(isInvoiceDomLoading(el(""))).toBe(true);
  });

  it("is false once the invoice has rendered", () => {
    expect(isInvoiceDomLoading(el("<div>Tax Invoice RAJHANS INV/26-27/1 SHIRT LINING 950.00</div>"))).toBe(false);
  });
});
