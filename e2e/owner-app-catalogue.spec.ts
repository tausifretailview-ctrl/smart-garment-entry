import { readFileSync } from "node:fs";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Owner / staff phone app (Dec 2026): Menu → Product Catalogue — pick products and save the PDF
 * or send it on WhatsApp, the same screen as Field Sales → Catalogue. Product photos links to it.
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

test.use({ viewport: { width: 360, height: 760 } });

test("owner app: Menu → Product Catalogue, pick products and save the PDF above the tab bar", async ({ page, backend }, testInfo) => {
  const silk = product("p1", "SILK KURTA");
  const cotton = product("p2", "COTTON KURTA");
  backend
    .addRows("products", [silk, cotton])
    .addRows("product_variants", [variant("v1", silk, "M", 3), variant("v2", cotton, "L", 2)])
    .addRows("product_images", [])
    .addRows("sales", [])
    .addRows("purchase_bills", [])
    .addRows("voucher_entries", []);

  await page.goto(`/${E2E_ORG_SLUG}/mobile-more`);
  await page.getByRole("button", { name: /Product Catalogue/ }).filter({ visible: true }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/owner-catalogue$/);

  const screen = page.getByTestId("owner-catalogue");
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(2);
  await expect(screen.getByTestId("fs-catalogue-count")).toHaveText("2 of 2 selected");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // The PDF / WhatsApp bar stays clear of the app's bottom tab bar.
  const send = screen.getByTestId("fs-catalogue-share");
  await expect(send).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" }).or(page.locator("nav.fixed.bottom-0")).first();
  const sendBox = await send.boundingBox();
  const navBox = await nav.boundingBox();
  if (sendBox && navBox) expect(sendBox.y + sendBox.height).toBeLessThanOrEqual(navBox.y + 1);

  await screen.getByTestId("fs-catalogue-card").filter({ hasText: "COTTON KURTA" }).click();
  await expect(screen.getByTestId("fs-catalogue-count")).toHaveText("1 of 2 selected");
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("owner-catalogue.png") });

  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), screen.getByTestId("fs-catalogue-download").click()]);
  const path = testInfo.outputPath("owner-catalogue.pdf");
  await dl.saveAs(path);
  const pdf = readFileSync(path).toString("latin1");
  expect(pdf.startsWith("%PDF-")).toBe(true);
  expect(pdf).toContain("SILK KURTA");
  expect(pdf).not.toContain("COTTON KURTA");

  // Options sheet opens from the header.
  await screen.getByTestId("fs-catalogue-options").click();
  await expect(page.getByTestId("fs-catalogue-options-sheet")).toBeVisible();
});

test("owner app: Product photos → Catalogue goes straight to the catalogue", async ({ page, backend }) => {
  backend
    .addRows("products", [])
    .addRows("product_variants", [])
    .addRows("product_images", [])
    .addRows("product_color_images", [])
    .addRows("sales", [])
    .addRows("purchase_bills", [])
    .addRows("voucher_entries", []);
  backend.onRpc("get_product_color_cards", () => []);
  await page.goto(`/${E2E_ORG_SLUG}/owner-photos`);
  await page.getByTestId("owner-photos-catalogue").click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/owner-catalogue$/);
  await expect(page.getByTestId("owner-catalogue")).toBeVisible();
});
