import { readFileSync } from "node:fs";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales (Nov 2026): salesmen get the Product Catalogue in the app — pick products, then
 * save the PDF or send it on WhatsApp. On by default; the shop can turn it off in Settings → Sale.
 */
const PHOTO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==";
const product = (id: string, name: string) => ({
  id, organization_id: E2E_ORG_ID, product_name: name, brand: "AURA", category: "KURTA", style: null, color: null,
  image_url: PHOTO, default_sale_price: 999, product_type: "goods", status: "active", deleted_at: null,
});
const variant = (id: string, p: ReturnType<typeof product>, size: string, stock: number) => ({
  id, product_id: p.id, organization_id: E2E_ORG_ID, size, color: "RED", barcode: `B${id}`, sale_price: 1100, mrp: 1500,
  pur_price: 500, stock_qty: stock, active: true, deleted_at: null, products: p,
});
const salesman = { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null };

test.use({ viewport: { width: 360, height: 760 } });

test("Field Sales: Catalogue from Home, pick products, save PDF and send on WhatsApp", async ({ page, backend }, testInfo) => {
  const silk = product("p1", "SILK KURTA");
  const cotton = product("p2", "COTTON KURTA");
  backend
    .addRows("employees", [salesman])
    .addRows("products", [silk, cotton])
    .addRows("product_variants", [variant("v1", silk, "M", 3), variant("v2", cotton, "L", 2)])
    .addRows("product_images", []);

  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("fs-quick-catalogue").click();

  const screen = page.getByTestId("fs-catalogue");
  await expect(screen).toBeVisible();
  // Full-screen flow: no bottom navigation behind the send bar.
  await expect(page.getByRole("navigation", { name: "Field Sales" })).toHaveCount(0);
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(2);
  await expect(screen.getByTestId("fs-catalogue-count")).toHaveText("2 of 2 selected");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Tap a card to leave it out.
  await screen.getByTestId("fs-catalogue-card").filter({ hasText: "COTTON KURTA" }).click();
  await expect(screen.getByTestId("fs-catalogue-count")).toHaveText("1 of 2 selected");
  await page.waitForTimeout(400); // let the card fade finish before the picture
  await page.screenshot({ path: testInfo.outputPath("fs-catalogue.png") });

  // Save the PDF on the phone.
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), screen.getByTestId("fs-catalogue-download").click()]);
  const path = testInfo.outputPath("fs-catalogue.pdf");
  await dl.saveAs(path);
  const pdf = readFileSync(path).toString("latin1");
  expect(pdf.startsWith("%PDF-")).toBe(true);
  expect(pdf).toContain("SILK KURTA");
  expect(pdf).not.toContain("COTTON KURTA");

  // Send on WhatsApp: where the phone cannot attach the file directly, the PDF is saved and
  // the customer's WhatsApp chat opens.
  await screen.getByTestId("fs-catalogue-options").click();
  await page.locator("#fs-catalogue-phone").fill("98220 12345");
  await page.getByRole("button", { name: "Done" }).click();
  // The "Catalogue ready" toast pauses while the mouse is over it, and "Done" sits where the
  // toast shows: move away and let it go, or it covers Send for good (a finger does not hover).
  await page.mouse.move(5, 5);
  await expect(page.getByText(/Catalogue ready/)).toHaveCount(0, { timeout: 15_000 });
  const opened: string[] = [];
  await page.context().route("https://wa.me/**", (route) => {
    opened.push(route.request().url());
    return route.fulfill({ body: "WhatsApp" });
  });
  await screen.getByTestId("fs-catalogue-share").click();
  await expect.poll(() => opened[0] ?? "").toContain("wa.me/919822012345");
  expect(decodeURIComponent(opened[0])).toContain("product catalogue");
});

test("Field Sales: no Catalogue when the shop turned it off", async ({ page, backend }) => {
  backend.addRows("employees", [salesman]);
  backend.tables.settings[0].sale_settings = { field_sales_catalogue: false };
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("fs-quick-my-orders")).toBeVisible();
  await expect(page.getByTestId("fs-quick-catalogue")).toHaveCount(0);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/catalogue`);
  await expect(page.getByText("Catalogue is turned off")).toBeVisible({ timeout: 60_000 });
});

test("Field Sales: more than 240 products are made as several PDFs, not an error", async ({ page, backend }) => {
  const products = Array.from({ length: 245 }, (_, i) => product(`p${i}`, `KURTA ${String(i).padStart(3, "0")}`));
  backend
    .addRows("employees", [salesman])
    .addRows("products", products)
    .addRows("product_variants", products.map((p, i) => variant(`v${i}`, p, "M", 2)))
    .addRows("product_images", []);

  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("fs-quick-catalogue").click();
  const screen = page.getByTestId("fs-catalogue");
  await expect(screen.getByTestId("fs-catalogue-count")).toHaveText("245 of 245 selected", { timeout: 30_000 });
  await expect(screen.getByTestId("fs-catalogue-parts")).toHaveText("Sent as 2 PDFs (up to 240 products each).");

  const names: string[] = [];
  page.on("download", (d) => names.push(d.suggestedFilename()));
  await screen.getByTestId("fs-catalogue-download").click();
  await expect.poll(() => names.length, { timeout: 60_000 }).toBe(2);
  expect(names.sort()).toEqual([expect.stringMatching(/^AURA - \d{2}-\d{2}-\d{4} \(Part 1 of 2\)\.pdf$/), expect.stringMatching(/^AURA - \d{2}-\d{2}-\d{4} \(Part 2 of 2\)\.pdf$/)]);
  await expect(page.getByText(/240 products per catalogue/)).toHaveCount(0);

  // Fewer than 241 selected: one PDF, no note.
  await screen.getByTestId("fs-catalogue-card").first().click();
  await screen.getByTestId("fs-catalogue-card").nth(1).click();
  await screen.getByTestId("fs-catalogue-card").nth(2).click();
  await screen.getByTestId("fs-catalogue-card").nth(3).click();
  await screen.getByTestId("fs-catalogue-card").nth(4).click();
  await expect(screen.getByTestId("fs-catalogue-count")).toHaveText("240 of 245 selected");
  await expect(screen.getByTestId("fs-catalogue-parts")).toHaveCount(0);
});

test("Field Sales catalogue: several brands / categories / size groups, sort A→Z / Z→A / price, ticks in search, preview", async ({ page, backend }, testInfo) => {
  const p = (id: string, name: string, brand: string, category: string, size_group_id: string | null) => ({ ...product(id, name), brand, category, size_group_id });
  const silk = p("p1", "SILK KURTA", "AURA", "KURTA", "sg-garments");
  const denim = p("p2", "DENIM JEANS", "LEVIS", "JEANS", "sg-garments");
  const shoe = p("p3", "LEATHER SHOE", "BATA", "FOOTWEAR", "sg-footwear");
  const apron = p("p4", "APRON", "AURA", "KITCHEN", null);
  const v = (id: string, prod: ReturnType<typeof p>, size: string, sale: number) => ({ ...variant(id, prod, size, 3), sale_price: sale, mrp: sale + 400 });
  const g = (id: string, group_name: string) => ({ id, organization_id: E2E_ORG_ID, group_name, sizes: [], created_at: null, updated_at: null });
  backend
    .addRows("employees", [salesman])
    .addRows("size_groups", [g("sg-garments", "GARMENTS"), g("sg-footwear", "FOOTWEAR")])
    .addRows("products", [silk, denim, shoe, apron])
    .addRows("product_variants", [v("v1", silk, "M", 1100), v("v2", denim, "32", 1500), v("v3", shoe, "8", 700), v("v4", apron, "FREE", 300)])
    .addRows("product_images", [])
    .honourInFilters("products");

  await page.goto(`/${E2E_ORG_SLUG}/salesman/catalogue`);
  const screen = page.getByTestId("fs-catalogue");
  const names = () => screen.getByTestId("fs-catalogue-card").locator("span.font-bold.text-slate-900").allTextContents();
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(4, { timeout: 60_000 });

  // Sort: A→Z by default, then Z→A, then price.
  await expect(screen.getByTestId("fs-catalogue-sort")).toHaveValue("name-asc");
  expect(await names()).toEqual(["APRON", "DENIM JEANS", "LEATHER SHOE", "SILK KURTA"]);
  await screen.getByTestId("fs-catalogue-sort").selectOption("name-desc");
  await expect.poll(names).toEqual(["SILK KURTA", "LEATHER SHOE", "DENIM JEANS", "APRON"]);
  await screen.getByTestId("fs-catalogue-sort").selectOption("price-asc");
  await expect.poll(names).toEqual(["APRON", "LEATHER SHOE", "SILK KURTA", "DENIM JEANS"]);
  await screen.getByTestId("fs-catalogue-sort").selectOption("name-asc");

  // Brands: tick two.
  await screen.getByTestId("fs-catalogue-brand").click();
  const brandList = page.getByTestId("fs-catalogue-brand-list");
  await brandList.getByRole("checkbox", { name: "AURA" }).click();
  await brandList.getByRole("checkbox", { name: "LEVIS" }).click();
  await page.keyboard.press("Escape");
  await expect(screen.getByTestId("fs-catalogue-brand")).toContainText("2 brands");
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(3);
  // Size group GARMENTS on top: AURA's APRON (no group) drops out.
  await screen.getByTestId("fs-catalogue-size-group").click();
  await page.getByTestId("fs-catalogue-size-group-list").getByRole("checkbox", { name: "GARMENTS" }).click();
  await page.keyboard.press("Escape");
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(2);
  await expect.poll(names).toEqual(["DENIM JEANS", "SILK KURTA"]);
  // Category KURTA: one left.
  await screen.getByTestId("fs-catalogue-category").click();
  await page.getByTestId("fs-catalogue-category-list").getByRole("checkbox", { name: "KURTA" }).click();
  await page.keyboard.press("Escape");
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("fs-catalogue-filters.png") });

  // Clear the filters ("All …"): the search list follows them, as on the computer.
  for (const [id, all] of [["brand", "All brands"], ["category", "All categories"], ["size-group", "All size groups"]]) {
    await screen.getByTestId(`fs-catalogue-${id}`).click();
    await page.getByTestId(`fs-catalogue-${id}-list`).getByRole("button", { name: all }).click();
    await page.keyboard.press("Escape");
  }
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(4);

  // Ticks in the search list: only the ticked products are shown and sent.
  await screen.getByTestId("fs-catalogue-search").fill("e");
  const list = page.getByTestId("catalogue-search-list");
  await list.getByRole("checkbox", { name: "Tick LEATHER SHOE" }).click();
  await list.getByRole("checkbox", { name: "Tick APRON" }).click();
  await expect(screen.getByTestId("fs-catalogue-picked")).toContainText("Ticked (2)");
  await page.keyboard.press("Escape");
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(2);
  await expect.poll(names).toEqual(["APRON", "LEATHER SHOE"]);

  // Preview (phone browser): the PDF in a window, with the ticked products.
  await screen.getByTestId("fs-catalogue-preview-open").click();
  const preview = page.getByTestId("catalogue-preview");
  await expect(preview).toBeVisible({ timeout: 30_000 });
  const src = await preview.getByTestId("catalogue-preview-frame").getAttribute("src");
  const pdfText = await page.evaluate(async (u) => {
    const buf = await (await fetch(u!)).arrayBuffer();
    return Array.from(new Uint8Array(buf), (b) => String.fromCharCode(b)).join("");
  }, src);
  expect(pdfText).toContain("LEATHER SHOE");
  expect(pdfText).not.toContain("SILK KURTA");
  // The PDF follows the sort: APRON before LEATHER SHOE.
  expect(pdfText.indexOf("APRON")).toBeLessThan(pdfText.indexOf("LEATHER SHOE"));
  await page.keyboard.press("Escape");
  await screen.getByTestId("fs-catalogue-picked-clear").click();
  await expect(screen.getByTestId("fs-catalogue-picked")).toHaveCount(0);
});
