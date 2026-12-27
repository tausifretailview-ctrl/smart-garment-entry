import { describe, expect, it } from "vitest";
import { filterByTransferPlan, planTransferSearch, type TransferSearchResult } from "./stockTransferSearch";

const row = (o: Partial<TransferSearchResult>): TransferSearchResult => ({
  id: "v",
  barcode: "117",
  size: null,
  color: null,
  stock_qty: 1,
  pur_price: 1000,
  sale_price: 1999,
  mrp: 2499,
  product_name: "MK MIDI",
  brand: null,
  category: "CLOTHS/GARMENTS",
  style: "KIDS GIRLS SKIRT",
  ...o,
});

describe("planTransferSearch", () => {
  it("keeps one word as before", () => {
    expect(planTransferSearch("117")).toEqual({ dbTerm: "117", textTokens: [], priceTokens: [] });
  });
  it("sends the longest word to the database, numbers are rates", () => {
    expect(planTransferSearch("mk midi 1999")).toEqual({ dbTerm: "midi", textTokens: ["mk"], priceTokens: ["1999"] });
  });
  it("only numbers: first is the code", () => {
    expect(planTransferSearch("117 1999")).toEqual({ dbTerm: "117", textTokens: [], priceTokens: ["1999"] });
  });
});

describe("filterByTransferPlan", () => {
  const rows = [row({ id: "a" }), row({ id: "b", sale_price: 2049, mrp: 2999 }), row({ id: "c", product_name: "ABC MIDI", sale_price: 1999 })];
  const ids = (q: string) => filterByTransferPlan(rows, planTransferSearch(q)).map((r) => r.id);
  it("matches sale rate or MRP", () => {
    expect(ids("mk midi 1999")).toEqual(["a"]);
    expect(ids("midi 2999")).toEqual(["b"]);
    expect(ids("117 20")).toEqual(["b"]);
  });
  it("matches other fields with the name", () => {
    expect(ids("midi skirt 1999")).toEqual(["a", "c"]);
  });
});
