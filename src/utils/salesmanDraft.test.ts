import { describe, expect, it } from "vitest";
import { salesmanDraftSignature, shouldOfferSalesmanDraft } from "./salesmanDraft";

const draft = (items: Array<[string, number]>, customer = "c1") => ({
  selectedCustomer: { id: customer },
  orderItems: items.map(([id, quantity]) => ({ variant: { id }, quantity })),
});

describe("Field Sales: the 'Unsaved Sale Order' question", () => {
  it("is asked only for a draft with products, before a new order is started", () => {
    expect(shouldOfferSalesmanDraft(draft([["v1", 2]]), 0)).toBe(true);
    // Only a customer picked, then Back: nothing to resume.
    expect(shouldOfferSalesmanDraft(draft([]), 0)).toBe(false);
    expect(shouldOfferSalesmanDraft(null, 0)).toBe(false);
    // A new order already has products on screen.
    expect(shouldOfferSalesmanDraft(draft([["v1", 2]]), 3)).toBe(false);
  });

  it("closed with Back: not asked again for the same draft, asked for a changed one", () => {
    const d = draft([["v1", 2], ["v2", 1]]);
    const sig = salesmanDraftSignature(d);
    expect(shouldOfferSalesmanDraft(d, 0, sig)).toBe(false);
    expect(shouldOfferSalesmanDraft(draft([["v2", 1], ["v1", 2]]), 0, sig)).toBe(false); // same lines, other order
    expect(shouldOfferSalesmanDraft(draft([["v1", 3], ["v2", 1]]), 0, sig)).toBe(true);
    expect(shouldOfferSalesmanDraft(draft([["v1", 2], ["v2", 1]], "c2"), 0, sig)).toBe(true);
  });
});
