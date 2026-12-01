import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { saleReturnChoicesToAsk, toSaleReturnBarcodeChoices } from "./saleReturnBarcodeLookup";

const row = (id: string, mrp: number, over: Record<string, unknown> = {}) => ({
  id, product_id: "p1", size: "32", color: "BLUE", sale_price: mrp, mrp, stock_qty: 3, barcode: "195",
  products: { id: "p1", product_name: "LADIES JEANS", brand: "JUST JEANS", category: "JEANS", hsn_code: "6204", gst_per: 5, style: "SLIM", deleted_at: null },
  ...over,
});

describe("sale return: one barcode on several items", () => {
  it("lists every item with the barcode once, with its price", () => {
    const choices = toSaleReturnBarcodeChoices([row("v999", 999), row("v1299", 1299), row("v999", 999), row("gone", 500, { products: null })]);
    expect(choices.map((c) => `${c.variant.id}:${c.variant.mrp}`)).toEqual(["v999:999", "v1299:1299"]);
    expect(choices[0].product).toMatchObject({ product_name: "LADIES JEANS", style: "SLIM" });
    expect(choices[0].variant.gst_per).toBe(5);
  });

  it("with no bill loaded, several items must be asked; one item needs no question", () => {
    const all = toSaleReturnBarcodeChoices([row("v999", 999), row("v1299", 1299)]);
    expect(saleReturnChoicesToAsk(all, [])).toHaveLength(2);
    expect(saleReturnChoicesToAsk(all.slice(0, 1), [])).toHaveLength(1);
  });

  it("a loaded bill names the item: only the bill's item(s) are offered", () => {
    const all = toSaleReturnBarcodeChoices([row("v999", 999), row("v1299", 1299), row("v1499", 1499)]);
    // The bill sold the 1299 one: no question, and not the first match (999).
    expect(saleReturnChoicesToAsk(all, ["v1299", "other"]).map((c) => c.variant.id)).toEqual(["v1299"]);
    // The bill sold two of them: ask between those two.
    expect(saleReturnChoicesToAsk(all, ["v999", "v1499"]).map((c) => c.variant.id)).toEqual(["v999", "v1499"]);
    // The bill has none of them: all are offered (the bill check then refuses, as before).
    expect(saleReturnChoicesToAsk(all, ["zzz"])).toHaveLength(3);
  });
});
