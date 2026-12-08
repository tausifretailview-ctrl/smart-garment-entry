import { describe, expect, it } from "vitest";
import { buildProductCataloguePdf, catalogueLayoutGrid, type CatalogueItem } from "./productCatalogue";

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
