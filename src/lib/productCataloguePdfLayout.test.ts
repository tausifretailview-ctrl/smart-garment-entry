import { describe, expect, it } from "vitest";
import { buildProductCataloguePdf, catalogueLayoutGrid, sortCatalogueItems, type CatalogueItem } from "./productCatalogue";

const item = (n: number): CatalogueItem => ({
  id: `p${n}`,
  productIds: [`p${n}`],
  name: `ARTICLE ${n}`,
  brand: "AURA",
  category: "KURTA",
  style: "",
  imageUrl: null,
  sizes: ["M", "L"],
  sizeStock: [{ size: "M", qty: 1 }, { size: "L", qty: 2 }],
  colors: [],
  stock: 3,
  salePrice: { min: 900, max: 900 },
  mrp: { min: 1200, max: 1200 },
});

async function pdfText(layout: "3x3" | "2x2" | undefined, count: number) {
  const blob = await buildProductCataloguePdf(Array.from({ length: count }, (_, i) => item(i + 1)), {
    shop: { name: "TEST SHOP" },
    priceMode: "sale",
    layout,
  });
  return new TextDecoder("latin1").decode(await blob.arrayBuffer());
}

describe("catalogue PDF photos per page", () => {
  it("3 × 3 stays the default; 2 × 2 puts four on a page", () => {
    expect(catalogueLayoutGrid(undefined)).toMatchObject({ cols: 3, rows: 3, scale: 1 });
    expect(catalogueLayoutGrid("2x2")).toMatchObject({ cols: 2, rows: 2 });
    expect(catalogueLayoutGrid("2x2").scale).toBeGreaterThan(1);
  });

  it("nine articles fill one page by default and three pages at four per page", async () => {
    const nine = await pdfText(undefined, 9);
    expect(nine).toContain("Page 1 of 1");
    const four = await pdfText("2x2", 9);
    expect(four).toContain("Page 3 of 3");
    expect(four).toContain("ARTICLE 9");
  });
});

describe("sortCatalogueItems", () => {
  const it2 = (name: string, sale: number | null, mrp: number | null = null): CatalogueItem => ({
    ...item(1),
    id: name,
    name,
    salePrice: sale == null ? null : { min: sale, max: sale },
    mrp: mrp == null ? null : { min: mrp, max: mrp },
  });
  const list = [it2("kurta 10", 900), it2("Apron", null), it2("kurta 9", 1500), it2("Belt", null, 300)];
  const names = (sort: Parameters<typeof sortCatalogueItems>[1]) => sortCatalogueItems(list, sort).map((i) => i.name);

  it("name A→Z by default order, numbers in number order, any case", () => {
    expect(names("name-asc")).toEqual(["Apron", "Belt", "kurta 9", "kurta 10"]);
    expect(names("name-desc")).toEqual(["kurta 10", "kurta 9", "Belt", "Apron"]);
  });

  it("price low→high / high→low by sale price, else MRP; no price last", () => {
    expect(names("price-asc")).toEqual(["Belt", "kurta 10", "kurta 9", "Apron"]);
    expect(names("price-desc")).toEqual(["kurta 9", "kurta 10", "Belt", "Apron"]);
  });

  it("sorts by MRP first when the catalogue shows MRP", () => {
    const l = [it2("A", 500, 2000), it2("B", 900, 1000), it2("C", null, 1500)];
    expect(sortCatalogueItems(l, "price-asc", true).map((i) => i.name)).toEqual(["B", "C", "A"]);
    expect(sortCatalogueItems(l, "price-asc").map((i) => i.name)).toEqual(["A", "B", "C"]);
  });

  it("does not change the list it is given", () => {
    sortCatalogueItems(list, "name-desc");
    expect(list.map((i) => i.name)).toEqual(["kurta 10", "Apron", "kurta 9", "Belt"]);
  });
});
