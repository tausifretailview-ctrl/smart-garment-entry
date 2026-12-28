import { describe, expect, it } from "vitest";
import { pickSizeStockMatches, sizeStockServerWord, sizeStockTextTier } from "./sizeStockSearch";

// The shop's search for article "1990" (Dec 2026): the other footwear matched by HSN 6404 19 90
// or by a barcode containing 1990.
const p = (product_name: string, over: Record<string, string> = {}) => ({
  product_name, brand: "", style: "", category: "", color: "", hsn_code: "", barcode: "", ...over,
});
const art1990 = p("1990", { brand: "RED CHIEF", style: "GENT'S SHOE MOC", hsn_code: "64039990" });
const hybrid = p("Hybrid-113", { brand: "WELCOME", style: "LADIES SHOES", hsn_code: "64041990" });
const kiara = p("KIARA-11", { brand: "WELCOME", style: "LADIES SHOES", hsn_code: "64041990" });
const slider = p("4088021", { brand: "WOODLAND FF", barcode: "100019905" });
const slipper = p("4199021", { brand: "WOODLAND FF", barcode: "200019901" });
const art19901 = p("19901 KIDS", { brand: "LIBERTY" });

describe("Size Stock search", () => {
  it("1990: only the article, not products whose name, HSN or barcode contains 1990", () => {
    // 4199021 contains 1990 in its name too; the whole article number typed lists only 1990.
    const out = pickSizeStockMatches("1990", [hybrid, kiara, art1990, art19901, slipper], [slider]);
    expect(out.map((x) => x.product_name)).toEqual(["1990"]);
  });

  it("no product named exactly that: names containing it, best first", () => {
    const out = pickSizeStockMatches("1990", [hybrid, art19901, slipper], [slider]);
    expect(out.map((x) => x.product_name)).toEqual(["19901 KIDS", "4199021"]);
  });

  it("3-4 characters find the article first, best match on top", () => {
    const out = pickSizeStockMatches("199", [art19901, hybrid, art1990], [slipper]);
    expect(out.map((x) => x.product_name)).toEqual(["1990", "19901 KIDS"]);
    const kia = pickSizeStockMatches("kia", [p("NIKIA SHOE"), kiara], []);
    expect(kia.map((x) => x.product_name)).toEqual(["KIARA-11", "NIKIA SHOE"]);
  });

  it("a scanned or typed barcode still finds its product; a part barcode only when nothing else matches", () => {
    const exact = { ...slipper, barcode: "1990" };
    expect(pickSizeStockMatches("1990", [art1990], [exact]).map((x) => x.product_name)).toEqual(["4199021", "1990"]);
    expect(pickSizeStockMatches("00019905", [], [slider, slipper]).map((x) => x.product_name)).toEqual(["4088021", "4199021"]);
  });

  it("colour / category words still work; HSN only when nothing else matches", () => {
    const tan = p("1990", { color: "TAN" });
    expect(pickSizeStockMatches("tan", [tan], []).map((x) => x.product_name)).toEqual(["1990"]);
    expect(pickSizeStockMatches("6404", [hybrid, kiara], []).map((x) => x.product_name)).toEqual(["Hybrid-113", "KIARA-11"]);
    expect(sizeStockTextTier(hybrid, "1990")).toBe(3);
    expect(sizeStockTextTier(art1990, "red chief")).toBe(1);
  });

  it("asks the server for the most telling word, not a short number (JINDAL \"4 STAR\")", () => {
    expect(sizeStockServerWord("4 STAR")).toBe("STAR");
    expect(sizeStockServerWord("go ride 4 star")).toBe("ride");
    expect(sizeStockServerWord("1990 tan")).toBe("tan");
    expect(sizeStockServerWord("1990")).toBe("1990");
    expect(sizeStockServerWord("  1990  ")).toBe("1990");
    const star4 = p("4 STAR", { brand: "GO RIDE" });
    expect(pickSizeStockMatches("4 STAR", [p("7 STAR"), star4, p("Kids Star")], []).map((x) => x.product_name)).toEqual(["4 STAR"]);
  });
});
