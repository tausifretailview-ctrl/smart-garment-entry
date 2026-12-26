import { describe, expect, it } from "vitest";
import {
  catalogueFileName,
  buildCatalogueItems,
  catalogueDepartmentValues,
  catalogueSearchOptions,
  cataloguePriceLine,
  catalogueStockCounts,
  catalogueStockStatus,
  splitCatalogueParts,
  passesCatalogueStockFilter,
  type CatalogueProduct,
  type CatalogueVariant,
} from "./productCatalogue";
import { fitImageInBox, isUsableImageUrl } from "./productImages";

const products: CatalogueProduct[] = [
  { id: "p1", product_name: "Kurta", brand: "Aura", category: "Ethnic", image_url: "https://x.test/k.jpg", default_sale_price: 999 },
  { id: "p2", product_name: "Jeans", brand: "Denimo", category: "Bottom", image_url: null },
  { id: "p3", product_name: "Shirt", brand: "Aura", image_url: "javascript:alert(1)" },
];
const variants: CatalogueVariant[] = [
  { product_id: "p1", size: "XL", color: "Red", stock_qty: 2, sale_price: 1200, mrp: 1500 },
  { product_id: "p1", size: "M", color: "Blue", stock_qty: 3, sale_price: 1100, mrp: 1500 },
  { product_id: "p1", size: "S", color: "Red", stock_qty: 0, sale_price: 1100, mrp: 1500 },
  { product_id: "p2", size: "32", stock_qty: 5, sale_price: 800, mrp: 0 },
  { product_id: "p3", size: "40", stock_qty: 0, sale_price: 700 },
];

describe("buildCatalogueItems", () => {
  it("keeps in-stock sizes in garment order with price ranges", () => {
    const [kurta] = buildCatalogueItems(products, variants, { onlyInStock: true, onlyWithPhoto: true });
    expect(kurta.sizes).toEqual(["M", "XL"]);
    expect(kurta.stock).toBe(5);
    expect(kurta.salePrice).toEqual({ min: 1100, max: 1200 });
    expect(kurta.mrp).toEqual({ min: 1500, max: 1500 });
    expect(kurta.colors).toEqual(["Red", "Blue"]);
  });

  it("drops products with no usable photo unless a gallery photo is given", () => {
    const only = buildCatalogueItems(products, variants, { onlyInStock: false, onlyWithPhoto: true });
    expect(only.map((i) => i.id)).toEqual(["p1"]);
    const withGallery = buildCatalogueItems(products, variants, {
      onlyInStock: true,
      onlyWithPhoto: true,
      images: new Map([["p2", "https://x.test/j.jpg"]]),
    });
    expect(withGallery.map((i) => i.id)).toEqual(["p1", "p2"]);
    expect(withGallery[1].imageUrl).toBe("https://x.test/j.jpg");
  });

  it("drops out-of-stock products only when asked", () => {
    const all = buildCatalogueItems(products, variants, { onlyInStock: false, onlyWithPhoto: false });
    expect(all.map((i) => i.id)).toEqual(["p1", "p2", "p3"]);
    expect(all[0].sizes).toEqual(["S", "M", "XL"]);
    const inStock = buildCatalogueItems(products, variants, { onlyInStock: true, onlyWithPhoto: false });
    expect(inStock.map((i) => i.id)).toEqual(["p1", "p2"]);
  });
});

describe("catalogue stock filter", () => {
  it("in stock = quantity above 0 (low stock included); low = 1 to 5; out = 0", () => {
    expect(catalogueStockStatus(0)).toBe("out");
    expect(catalogueStockStatus(5)).toBe("low");
    expect(catalogueStockStatus(6)).toBe("in");
    expect(passesCatalogueStockFilter(3, "in")).toBe(true);
    expect(passesCatalogueStockFilter(0, "in")).toBe(false);
    expect(passesCatalogueStockFilter(3, "low")).toBe(true);
    expect(passesCatalogueStockFilter(9, "low")).toBe(false);
    expect(passesCatalogueStockFilter(0, "out")).toBe(true);
    expect(passesCatalogueStockFilter(0, "all")).toBe(true);
  });

  it("each button lists its own products, with quantity per size", () => {
    const stock = (filter: "in" | "low" | "out" | "all") =>
      buildCatalogueItems(products, variants, { stock: filter, onlyWithPhoto: false });
    expect(stock("in").map((i) => i.id)).toEqual(["p1", "p2"]);
    expect(stock("low").map((i) => i.id)).toEqual(["p1", "p2"]);
    expect(stock("out").map((i) => i.id)).toEqual(["p3"]);
    expect(stock("all").map((i) => i.id)).toEqual(["p1", "p2", "p3"]);
    // In stock: only sizes with stock, each with its quantity.
    expect(stock("in")[0].sizeStock).toEqual([
      { size: "M", qty: 3 },
      { size: "XL", qty: 2 },
    ]);
    // Out of stock: every size is listed, at 0.
    expect(stock("out")[0].sizeStock).toEqual([{ size: "40", qty: 0 }]);
    expect(stock("out")[0].stock).toBe(0);
  });

  it("counts for the buttons follow the photo switch", () => {
    expect(catalogueStockCounts(products, variants, { onlyWithPhoto: false })).toEqual({ in: 2, low: 2, out: 1, all: 3 });
    expect(catalogueStockCounts(products, variants, { onlyWithPhoto: true })).toEqual({ in: 1, low: 1, out: 0, all: 1 });
  });
});

describe("cataloguePriceLine", () => {
  const [kurta, jeans] = buildCatalogueItems(products, variants, {
    onlyInStock: true,
    onlyWithPhoto: false,
  });
  it("formats each mode", () => {
    expect(cataloguePriceLine(kurta, "sale")).toBe("Rs.1,100 - 1,200");
    expect(cataloguePriceLine(kurta, "mrp")).toBe("MRP Rs.1,500");
    expect(cataloguePriceLine(kurta, "both")).toBe("Rs.1,100 - 1,200  (MRP Rs.1,500)");
    expect(cataloguePriceLine(kurta, "none")).toBe("");
  });
  it("falls back to the sale price when there is no MRP", () => {
    expect(cataloguePriceLine(jeans, "mrp")).toBe("Rs.800");
    expect(cataloguePriceLine(jeans, "both")).toBe("Rs.800");
  });
  it("never shows the sale price with noSale (Field Sales)", () => {
    expect(cataloguePriceLine(kurta, "mrp", { noSale: true })).toBe("MRP Rs.1,500");
    expect(cataloguePriceLine(kurta, "sale", { noSale: true })).toBe("MRP Rs.1,500");
    expect(cataloguePriceLine(jeans, "mrp", { noSale: true })).toBe("");
    expect(cataloguePriceLine(kurta, "none", { noSale: true })).toBe("");
  });
});

describe("product image helpers", () => {
  it("accepts only http(s), data:image and blob URLs", () => {
    expect(isUsableImageUrl("https://a/b.jpg")).toBe(true);
    expect(isUsableImageUrl("data:image/png;base64,AA")).toBe(true);
    expect(isUsableImageUrl("javascript:alert(1)")).toBe(false);
    expect(isUsableImageUrl("")).toBe(false);
    expect(isUsableImageUrl(null)).toBe(false);
  });
  it("fits an image into a box, centred", () => {
    expect(fitImageInBox({ dataUrl: "", width: 200, height: 100 }, 0, 0, 10, 10)).toEqual({ x: 0, y: 2.5, w: 10, h: 5 });
    expect(fitImageInBox({ dataUrl: "", width: 100, height: 200 }, 5, 5, 10, 10)).toEqual({ x: 7.5, y: 5, w: 5, h: 10 });
  });
});

describe("one card per article (Jindal Trading, Dec 2026)", () => {
  // "959" RED CHIEF TAN bought three times at different prices; only one row has a photo.
  const article: CatalogueProduct[] = [
    { id: "a1", product_name: "959", brand: "RED CHIEF", color: "TAN", image_url: null },
    { id: "a2", product_name: "959 ", brand: "Red Chief", color: "tan", image_url: "https://x.test/959.jpg" },
    { id: "a3", product_name: "959", brand: "RED CHIEF", color: "TAN", image_url: null },
    { id: "b1", product_name: "959", brand: "RED CHIEF", color: "BLACK", image_url: "https://x.test/959b.jpg" },
  ];
  const lots: CatalogueVariant[] = [
    { product_id: "a1", size: "7", stock_qty: 7, sale_price: 1611, mrp: 2795 },
    { product_id: "a2", size: "6", stock_qty: 10, sale_price: 1553, mrp: 2795 },
    { product_id: "a2", size: "11", stock_qty: 4, sale_price: 1553, mrp: 2795 },
    { product_id: "a3", size: "5", stock_qty: 3, sale_price: 1426, mrp: 2595 },
    { product_id: "a3", size: "7", stock_qty: 2, sale_price: 1426, mrp: 2595 },
    { product_id: "b1", size: "8", stock_qty: 9, sale_price: 1553, mrp: 2795 },
  ];

  it("joins the same name, brand and colour into one card with every size and the stock added up", () => {
    const items = buildCatalogueItems(article, lots, { stock: "in", onlyWithPhoto: true });
    expect(items.map((i) => [i.id, i.productIds, i.sizes, i.stock])).toEqual([
      ["a1", ["a1", "a2", "a3"], ["5", "6", "7", "11"], 26],
      ["b1", ["b1"], ["8"], 9],
    ]);
    // Size 7 is in two lots: 7 + 2.
    expect(items[0].sizeStock.find((s) => s.size === "7")?.qty).toBe(9);
    // The photo of the row that has one; prices as a range.
    expect(items[0].imageUrl).toBe("https://x.test/959.jpg");
    expect(cataloguePriceLine(items[0], "sale")).toBe("Rs.1,426 - 1,611");
    expect(cataloguePriceLine(items[0], "mrp")).toBe("MRP Rs.2,595 - 2,795");
  });

  it("the stock buttons count articles, not rows", () => {
    expect(catalogueStockCounts(article, lots, { onlyWithPhoto: false })).toEqual({ in: 2, low: 0, out: 0, all: 2 });
  });
});

describe("splitCatalogueParts", () => {
  const n = (k: number) => Array.from({ length: k }, (_, i) => i);
  it("one part up to the limit", () => {
    expect(splitCatalogueParts(n(240), 240).map((p) => p.length)).toEqual([240]);
    expect(splitCatalogueParts([], 240)).toEqual([]);
  });
  it("splits a big selection evenly, keeping the order", () => {
    const parts = splitCatalogueParts(n(814), 240);
    expect(parts.map((p) => p.length)).toEqual([204, 204, 203, 203]);
    expect(parts.flat()).toEqual(n(814));
    expect(splitCatalogueParts(n(241), 240).map((p) => p.length)).toEqual([121, 120]);
  });
});

describe("catalogueSearchOptions (tick products in the search list)", () => {
  it("gives one option per product name, with the first brand / category and any photo", () => {
    const out = catalogueSearchOptions(
      [
        { product_name: " DENIM JEANS ", brand: "", category: "JEANS", image_url: null },
        { product_name: "DENIM JEANS", brand: "LEVIS", category: "OTHER", image_url: "https://x/p.jpg" },
        { product_name: "SILK KURTA", brand: "AURA", category: "KURTA", image_url: "" },
      ],
      10,
    );
    expect(out).toEqual([
      { name: "DENIM JEANS", brand: "LEVIS", category: "JEANS", hasPhoto: true },
      { name: "SILK KURTA", brand: "AURA", category: "KURTA", hasPhoto: false },
    ]);
  });

  it("skips blank names and stops at the limit", () => {
    const rows = [{ product_name: "" }, { product_name: "A" }, { product_name: "B" }, { product_name: "C" }, { product_name: "A", image_url: "u" }];
    const out = catalogueSearchOptions(rows, 2);
    expect(out.map((o) => o.name)).toEqual(["A", "B"]);
    expect(out[0].hasPhoto).toBe(true);
  });
});

describe("catalogueFileName", () => {
  const date = new Date(2026, 11, 9);
  it("names the file after the ticked brand and the date", () => {
    expect(catalogueFileName({ tickedBrands: ["JTC"], itemBrands: ["JTC"], shopName: "KS Footwear", date })).toBe("JTC - 09-12-2026.pdf");
  });
  it("uses the products' own brand when no brand is ticked", () => {
    expect(catalogueFileName({ tickedBrands: [], itemBrands: ["JTC", "jtc", " JTC "], shopName: "KS", date })).toBe("JTC - 09-12-2026.pdf");
    expect(catalogueFileName({ tickedBrands: [], itemBrands: ["JTC", "Lux"], shopName: "KS", date })).toBe("JTC, Lux - 09-12-2026.pdf");
  });
  it("falls back to the shop name for many or no brands", () => {
    expect(catalogueFileName({ tickedBrands: [], itemBrands: ["A", "B", "C", "D"], shopName: "KS Footwear", date })).toBe("KS Footwear Catalogue - 09-12-2026.pdf");
    expect(catalogueFileName({ tickedBrands: [], itemBrands: ["", " "], shopName: "", date })).toBe("Product Catalogue - 09-12-2026.pdf");
  });
  it("shortens a long list of ticked brands", () => {
    expect(catalogueFileName({ tickedBrands: ["A", "B", "C", "D", "E"], itemBrands: [], shopName: "KS", date })).toBe("A, B, C +2 - 09-12-2026.pdf");
  });
  it("adds the part number and drops characters a file name cannot hold", () => {
    expect(
      catalogueFileName({ tickedBrands: ["JTC/Kids:*"], itemBrands: [], shopName: "KS", date, part: { index: 1, count: 3 } }),
    ).toBe("JTC Kids - 09-12-2026 (Part 2 of 3).pdf");
    expect(catalogueFileName({ tickedBrands: ["JTC"], itemBrands: [], shopName: "KS", date, part: { index: 0, count: 1 } })).toBe("JTC - 09-12-2026.pdf");
  });
});

describe("catalogueDepartmentValues", () => {
  it("groups spellings of one department and keeps every stored value", () => {
    const out = catalogueDepartmentValues(["GENTS", "Gents ", "gents", "LADIES", "", null, "  ", "KIDS", "GENTS"]);
    expect(Object.keys(out).sort()).toEqual(["GENTS", "KIDS", "LADIES"]);
    expect(out.GENTS).toEqual(["GENTS", "Gents ", "gents"]);
    expect(out.KIDS).toEqual(["KIDS"]);
  });
});
