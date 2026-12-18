import { readFileSync } from "node:fs";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Product photos (Nov 2026): Quick Stock shows a Photo column only when a product has a photo,
 * and the Product Catalogue page sends customers a PDF with photo, sizes and price.
 */
// A 2×2 red PNG — data URLs need no network, so the PDF really embeds it.
const PHOTO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==";

const product = (id: string, name: string, image_url: string | null) => ({
  id, organization_id: E2E_ORG_ID, product_name: name, brand: "AURA", category: "KURTA", style: null, color: null,
  image_url, default_sale_price: 999, product_type: "goods", status: "active", deleted_at: null,
});
const variant = (id: string, p: ReturnType<typeof product>, size: string, stock: number, sale: number) => ({
  id, product_id: p.id, organization_id: E2E_ORG_ID, size, color: "RED", barcode: `B${id}`, sale_price: sale, mrp: 1500,
  pur_price: 500, stock_qty: stock, active: true, deleted_at: null, products: p,
});

test("Product Catalogue lists products with photos and downloads a PDF", async ({ page, backend }, testInfo) => {
  const withPhoto = product("p1", "SILK KURTA", PHOTO);
  const noPhoto = product("p2", "PLAIN KURTA", null);
  const soldOut = product("p3", "COTTON KURTA", PHOTO);
  backend
    .addRows("products", [withPhoto, noPhoto, soldOut])
    .addRows("product_variants", [
      variant("v5", soldOut, "L", 0, 900),
      variant("v1", withPhoto, "XL", 2, 1200),
      variant("v2", withPhoto, "M", 3, 1100),
      variant("v3", withPhoto, "S", 0, 1100),
      variant("v4", noPhoto, "M", 4, 800),
    ])
    .addRows("product_images", []);

  await page.goto(`/${E2E_ORG_SLUG}/product-catalogue`);
  await expect(page.getByRole("heading", { name: /Product Catalogue/ })).toBeVisible({ timeout: 60_000 });
  // "Only with photo" is on by default: the product with no photo is left out.
  await expect(page.getByTestId("catalogue-card")).toHaveCount(1);
  await expect(page.getByTestId("catalogue-card")).toContainText("SILK KURTA");
  await expect(page.getByTestId("catalogue-card")).toContainText("Sizes: M, XL");
  // Price on catalogue opens on MRP (Dec 2026); Sale price is still a choice.
  await expect(page.getByTestId("catalogue-card")).toContainText("MRP Rs.1,500");

  // Opens on photo + in stock; the stock badge on the card shows the quantity in hand.
  await expect(page.getByTestId("catalogue-stock-in")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("catalogue-card-stock")).toHaveText("Stock 5");

  // Stock filter buttons: the out-of-stock product (with a photo) only under Out of stock / All.
  await page.getByTestId("catalogue-stock-out").click();
  await expect(page.getByTestId("catalogue-card")).toHaveCount(1);
  await expect(page.getByTestId("catalogue-card")).toContainText("COTTON KURTA");
  await expect(page.getByTestId("catalogue-card-stock")).toHaveText("Out of stock");
  await page.getByTestId("catalogue-stock-all").click();
  await expect(page.getByTestId("catalogue-card")).toHaveCount(2);
  await page.getByTestId("catalogue-stock-in").click();
  await expect(page.getByTestId("catalogue-card")).toHaveCount(1);
  await expect(page.getByTestId("catalogue-card")).toContainText("SILK KURTA");

  await page.locator("#catalogue-with-photo").click();
  await expect(page.getByTestId("catalogue-card")).toHaveCount(2);
  await expect(page.getByTestId("catalogue-count")).toHaveText("2 of 2 products selected");
  // Tapping a card leaves it out of the PDF.
  await page.getByTestId("catalogue-card").filter({ hasText: "PLAIN KURTA" }).click();
  await expect(page.getByTestId("catalogue-count")).toHaveText("1 of 2 products selected");
  await page.screenshot({ path: testInfo.outputPath("catalogue.png") });

  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.getByTestId("catalogue-download").click()]);
  // Named after the brand and the date: "AURA - 09-12-2026.pdf".
  expect(dl.suggestedFilename()).toMatch(/^AURA - \d{2}-\d{2}-\d{4}\.pdf$/);
  const path = testInfo.outputPath("catalogue.pdf");
  await dl.saveAs(path);
  const pdf = readFileSync(path).toString("latin1");
  expect(pdf.startsWith("%PDF-")).toBe(true);
  expect(pdf).toContain("SILK KURTA");
  expect(pdf).not.toContain("PLAIN KURTA");
  expect(pdf).toContain("/Subtype /Image");
});

test("Quick Stock shows a Photo column only when a product has a photo", async ({ page, backend }, testInfo) => {
  const withPhoto = product("p1", "SILK KURTA", PHOTO);
  const noPhoto = product("p2", "PLAIN KURTA", null);
  // Quick Stock embeds the product as `product` (the mock returns rows as stored).
  const quick = (v: ReturnType<typeof variant>) => ({ ...v, product: v.products });
  backend
    .addRows("products", [withPhoto, noPhoto])
    .addRows("product_variants", [quick(variant("v1", withPhoto, "M", 3, 1100)), quick(variant("v4", noPhoto, "M", 4, 800))]);

  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  await page.getByRole("button", { name: "Quick Stock" }).click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder(/Search by barcode/).fill("KURTA");
  await expect(dialog.getByText("SILK KURTA").first()).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByTestId("product-thumb")).toHaveCount(1);
  await expect(dialog.getByRole("columnheader", { name: "Photo" })).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath("quick-stock.png") });

  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), dialog.getByTestId("quick-stock-pdf").click()]);
  expect(dl.suggestedFilename()).toMatch(/^Quick_Stock_.*\.pdf$/);
  const path = testInfo.outputPath("quick-stock.pdf");
  await dl.saveAs(path);
  const pdf = readFileSync(path).toString("latin1");
  expect(pdf).toContain("SILK KURTA");
  expect(pdf).toContain("/Subtype /Image");
});

test("Product Catalogue: tick several brands / categories, tick products in the search list, preview the PDF", async ({ page, backend }, testInfo) => {
  const p = (id: string, name: string, brand: string, category: string) => ({ ...product(id, name, PHOTO), brand, category });
  const silk = p("p1", "SILK KURTA", "AURA", "KURTA");
  const linen = p("p2", "LINEN SHIRT", "LEE", "SHIRT");
  const denim = p("p3", "DENIM JEANS", "LEVIS", "JEANS");
  const cotton = p("p4", "COTTON KURTA", "AURA", "KURTA");
  backend
    .addRows("products", [silk, linen, denim, cotton])
    .addRows("product_variants", [
      variant("v1", silk, "M", 2, 1100),
      variant("v2", linen, "L", 3, 900),
      variant("v3", denim, "32", 4, 1500),
      variant("v4", cotton, "S", 5, 700),
    ])
    .addRows("product_images", [])
    .honourInFilters("products");

  await page.goto(`/${E2E_ORG_SLUG}/product-catalogue`);
  await expect(page.getByRole("heading", { name: /Product Catalogue/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("catalogue-card")).toHaveCount(4);

  // Brand: tick two of three.
  await page.getByTestId("catalogue-brand").click();
  const brandList = page.getByTestId("catalogue-brand-list");
  await brandList.getByRole("checkbox", { name: "AURA" }).click();
  await brandList.getByRole("checkbox", { name: "LEE" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("catalogue-brand")).toHaveText(/2 brands/);
  await expect(page.getByTestId("catalogue-card")).toHaveCount(3);
  await expect(page.getByTestId("catalogue-grid")).not.toContainText("DENIM JEANS");

  // Category on top: only KURTA of those brands.
  await page.getByTestId("catalogue-category").click();
  await page.getByTestId("catalogue-category-list").getByRole("checkbox", { name: "KURTA" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("catalogue-category")).toHaveText(/KURTA/);
  await expect(page.getByTestId("catalogue-card")).toHaveCount(2);

  // Back to all brands and categories.
  await page.getByTestId("catalogue-brand").click();
  await page.getByTestId("catalogue-brand-list").getByRole("button", { name: "All brands" }).click();
  await page.keyboard.press("Escape");
  await page.getByTestId("catalogue-category").click();
  await page.getByTestId("catalogue-category-list").getByRole("button", { name: "All categories" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("catalogue-card")).toHaveCount(4);

  // Search list with tick boxes: tick two products; the catalogue is just those two.
  await page.locator("#catalogue-search").fill("e");
  const list = page.getByTestId("catalogue-search-list");
  await expect(list.getByTestId("catalogue-search-option")).not.toHaveCount(0);
  await list.getByRole("checkbox", { name: "Tick DENIM JEANS" }).click();
  await list.getByRole("checkbox", { name: "Tick LINEN SHIRT" }).click();
  await expect(list).toBeVisible(); // stays open while ticking
  await expect(page.getByTestId("catalogue-picked")).toContainText("Ticked products (2)");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("catalogue-card")).toHaveCount(2);
  await expect(page.getByTestId("catalogue-grid")).toContainText("DENIM JEANS");
  await expect(page.getByTestId("catalogue-grid")).toContainText("LINEN SHIRT");
  await expect(page.getByTestId("catalogue-count")).toHaveText("2 of 2 products selected");

  // Preview: the PDF in a window before sending.
  await page.getByTestId("catalogue-preview-open").click();
  const preview = page.getByTestId("catalogue-preview");
  await expect(preview).toBeVisible({ timeout: 30_000 });
  const src = await preview.getByTestId("catalogue-preview-frame").getAttribute("src");
  expect(src).toMatch(/^blob:/);
  const pdfText = await page.evaluate(async (u) => {
    const buf = await (await fetch(u!)).arrayBuffer();
    return Array.from(new Uint8Array(buf), (b) => String.fromCharCode(b)).join("");
  }, src);
  expect(pdfText.startsWith("%PDF-")).toBe(true);
  expect(pdfText).toContain("DENIM JEANS");
  expect(pdfText).not.toContain("SILK KURTA");
  await page.screenshot({ path: testInfo.outputPath("catalogue-preview.png") });
  // Download from the preview window.
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), preview.getByTestId("catalogue-preview-download").click()]);
  // Ticked products of two brands: both brands name the file.
  expect(dl.suggestedFilename()).toMatch(/^LEVIS, LEE - \d{2}-\d{2}-\d{4}\.pdf$/);
  await page.keyboard.press("Escape");

  // Clear ticks: the search applies again.
  await page.getByTestId("catalogue-picked-clear").click();
  await expect(page.getByTestId("catalogue-picked")).toHaveCount(0);

  // 4 big photos per A4 page (2 × 2) instead of the default 9; the choice is remembered.
  await expect(page.getByTestId("catalogue-layout-3x3")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("catalogue-layout-2x2").click();
  await expect(page.getByTestId("catalogue-layout-2x2")).toHaveAttribute("aria-pressed", "true");
  const [dl2] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.getByTestId("catalogue-download").click()]);
  const path2 = testInfo.outputPath("catalogue-2x2.pdf");
  await dl2.saveAs(path2);
  const pdf2 = readFileSync(path2).toString("latin1");
  expect(pdf2.startsWith("%PDF-")).toBe(true);
  expect(pdf2).toContain("/Subtype /Image");
  const cards = await page.getByTestId("catalogue-card").count();
  expect(pdf2).toContain(`Page ${Math.ceil(cards / 4)} of ${Math.ceil(cards / 4)}`);
  expect(await page.evaluate(() => localStorage.getItem("ezzy.catalogue.pdfLayout"))).toBe("2x2");
});

test("Product Catalogue: tick size groups in the Size group drop-down", async ({ page, backend }) => {
  const g = (id: string, group_name: string) => ({ id, organization_id: E2E_ORG_ID, group_name, sizes: [], created_at: null, updated_at: null });
  const p = (id: string, name: string, size_group_id: string | null) => ({ ...product(id, name, PHOTO), size_group_id });
  const kurta = p("p1", "SILK KURTA", "sg-garments");
  const shirt = p("p2", "LINEN SHIRT", "sg-garments");
  const shoe = p("p3", "LEATHER SHOE", "sg-footwear");
  const stole = p("p4", "COTTON STOLE", null);
  backend
    .addRows("size_groups", [g("sg-garments", "GARMENTS"), g("sg-footwear", "FOOTWEAR"), g("sg-kids", "KIDS")])
    .addRows("products", [kurta, shirt, shoe, stole])
    .addRows("product_variants", [
      // MRP follows the sale price, so price sort (by MRP while the catalogue shows MRP) keeps this order.
      { ...variant("v1", kurta, "M", 2, 1100), mrp: 1500 },
      { ...variant("v2", shirt, "L", 3, 900), mrp: 1300 },
      { ...variant("v3", shoe, "8", 4, 1500), mrp: 1900 },
      { ...variant("v4", stole, "FREE", 5, 700), mrp: 1100 },
    ])
    .addRows("product_images", [])
    .honourInFilters("products");

  await page.goto(`/${E2E_ORG_SLUG}/product-catalogue`);
  await expect(page.getByRole("heading", { name: /Product Catalogue/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("catalogue-card")).toHaveCount(4);

  await page.getByTestId("catalogue-size-group").click();
  const list = page.getByTestId("catalogue-size-group-list");
  await expect(list.getByRole("checkbox")).toHaveCount(3);
  await list.getByRole("checkbox", { name: "FOOTWEAR" }).click();
  await expect(page.getByTestId("catalogue-card")).toHaveCount(1);
  await expect(page.getByTestId("catalogue-grid")).toContainText("LEATHER SHOE");
  await list.getByRole("checkbox", { name: "GARMENTS" }).click();
  await expect(page.getByTestId("catalogue-size-group")).toContainText("2 size groups");
  await expect(page.getByTestId("catalogue-card")).toHaveCount(3);
  await expect(page.getByTestId("catalogue-grid")).not.toContainText("COTTON STOLE");
  // A group with no products shows none.
  await list.getByRole("button", { name: "All size groups" }).click();
  await list.getByRole("checkbox", { name: "KIDS" }).click();
  await expect(page.getByTestId("catalogue-card")).toHaveCount(0);
  await list.getByRole("button", { name: "All size groups" }).click();
  await expect(page.getByTestId("catalogue-card")).toHaveCount(4);
  await page.keyboard.press("Escape");

  // Sort: Name A → Z by default, then Z → A and by price; the PDF keeps the order.
  const names = async () =>
    (await page.getByTestId("catalogue-grid").getByRole("checkbox").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).map((l) =>
      String(l).replace(/^Include /, ""),
    );
  await expect(page.getByTestId("catalogue-sort")).toContainText("Name A → Z");
  expect(await names()).toEqual(["COTTON STOLE", "LEATHER SHOE", "LINEN SHIRT", "SILK KURTA"]);
  await page.getByTestId("catalogue-sort").click();
  await page.getByRole("option", { name: "Name Z → A" }).click();
  await expect.poll(names).toEqual(["SILK KURTA", "LINEN SHIRT", "LEATHER SHOE", "COTTON STOLE"]);
  await page.getByTestId("catalogue-sort").click();
  await page.getByRole("option", { name: "Price high → low" }).click();
  await expect.poll(names).toEqual(["LEATHER SHOE", "SILK KURTA", "LINEN SHIRT", "COTTON STOLE"]);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.getByTestId("catalogue-download").click()]);
  const pdf = readFileSync(await dl.path()).toString("latin1");
  expect(pdf.indexOf("LEATHER SHOE")).toBeGreaterThan(-1);
  expect(pdf.indexOf("LEATHER SHOE")).toBeLessThan(pdf.indexOf("COTTON STOLE"));
});
