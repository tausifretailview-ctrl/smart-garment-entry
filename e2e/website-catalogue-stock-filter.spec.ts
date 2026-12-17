import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, e2eOrganization } from "./support/mockBackend";

/**
 * Settings → Website (Dec 2026):
 * - Catalogue: Stock filter All / In stock / Out of stock, "In stock" by default.
 * - Add products: in-stock products in one load (only variants with stock are read); ones already on
 *   the website carry an "On website" tag and cannot be ticked again.
 * - Columns button: hide / show columns, kept on this computer.
 */
const product = (id: string, product_name: string) => ({
  id, organization_id: E2E_ORG_ID, product_name, brand: null, category: "2PC", image_url: null, default_sale_price: 999, deleted_at: null,
});
const variant = (id: string, product_id: string, size: string, stock_qty: number) => ({
  id, product_id, organization_id: E2E_ORG_ID, size, color: null, barcode: `9${id}`, sale_price: 999, stock_qty, deleted_at: null,
});

test("Website: Catalogue stock filter; Add products tags published products; Columns button", async ({ page, backend }) => {
  const org = { ...e2eOrganization, settings: { optional_menus: { website: true } } };
  backend.tables.organizations = [org];
  backend.tables.organization_members = backend.tables.organization_members.map((m) => ({ ...m, organizations: org }));
  backend
    .addRows("website_products", [
      { id: "w1", organization_id: E2E_ORG_ID, product_id: "p1", variant_id: null, is_active: true, display_order: 1, display_price: 999 },
      { id: "w2", organization_id: E2E_ORG_ID, product_id: "p2", variant_id: null, is_active: true, display_order: 2, display_price: 999 },
      { id: "w3", organization_id: E2E_ORG_ID, product_id: "p3", variant_id: null, is_active: true, display_order: 3, display_price: 999 },
    ])
    .addRows("products", [
      product("p1", "SILK KURTA"), product("p2", "DENIM JACKET"), product("p3", "COTTON SET"),
      product("p4", "LINEN SHIRT"), product("p5", "WOOL COAT"),
    ])
    .addRows("product_variants", [
      variant("v11", "p1", "M", 3), variant("v12", "p1", "L", 0),
      variant("v21", "p2", "M", 0),
      variant("v31", "p3", "S", 1),
      variant("v41", "p4", "L", 4), variant("v42", "p4", "XL", 0),
      variant("v51", "p5", "M", 0),
    ]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/website`);
  await page.getByRole("tab", { name: "Catalogue" }).filter({ visible: true }).first().click({ timeout: 60_000 });

  const rows = page.getByTestId("website-catalogue-row").filter({ visible: true });
  const filter = page.getByTestId("website-catalogue-stock-filter").filter({ visible: true });
  // Opens on "In stock".
  await expect(filter).toHaveValue("in_stock");
  await expect(rows).toHaveCount(2);
  await expect(filter.locator("option")).toHaveText(["All (3)", "In stock (2)", "Out of stock (1)"]);

  await filter.selectOption("out_of_stock");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("DENIM JACKET");

  await filter.selectOption("in_stock");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("SILK KURTA");
  await expect(rows.nth(1)).toContainText("COTTON SET");
  await page.screenshot({ path: test.info().outputPath("website-catalogue-in-stock.png") });

  await filter.selectOption("all");
  await expect(rows).toHaveCount(3);

  // Columns: Brand and Colour start hidden; untick Barcode, it stays off after a reload.
  const head = page.locator("thead").filter({ visible: true }).first();
  await expect(head).not.toContainText("Brand");
  await expect(head).toContainText("Barcode");
  await page.getByTestId("website-columns-catalogue").filter({ visible: true }).click();
  await page.getByRole("checkbox", { name: "Show Barcode" }).click();
  await page.keyboard.press("Escape");
  await expect(head).not.toContainText("Barcode");
  await page.reload();
  await page.getByRole("tab", { name: "Catalogue" }).filter({ visible: true }).first().click({ timeout: 60_000 });
  await expect(page.locator("thead").filter({ visible: true }).first()).not.toContainText("Barcode");

  // Add products: every product with stock; the two already on the website carry the tag.
  await page.getByRole("tab", { name: "Add products" }).filter({ visible: true }).first().click();
  const addRows = page.getByTestId("website-add-row").filter({ visible: true });
  await expect(addRows).toHaveCount(3, { timeout: 30_000 });
  await expect(page.getByTestId("website-add-published-tag").filter({ visible: true })).toHaveCount(2);
  const linen = addRows.filter({ hasText: "LINEN SHIRT" });
  await expect(linen).toContainText("L");
  await expect(linen).not.toContainText("XL");
  await expect(linen.getByTestId("website-add-published-tag")).toHaveCount(0);
  await expect(addRows.filter({ hasText: "SILK KURTA" }).getByRole("checkbox")).toBeDisabled();
  // Barcode column is a button; the window lists one line per size in stock.
  await linen.getByTestId("website-barcodes-button").click();
  const win = page.getByTestId("website-barcodes-window");
  await expect(win).toContainText("9v41");
  await expect(win).not.toContainText("9v42");
  await page.waitForTimeout(500); // let the window finish opening for the picture
  await page.screenshot({ path: test.info().outputPath("website-barcodes-window.png") });
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("website-add-products.png") });

  const show = page.getByTestId("website-add-show-filter").filter({ visible: true });
  await show.selectOption("unpublished");
  await expect(addRows).toHaveCount(1);
  await expect(addRows.first()).toContainText("LINEN SHIRT");
  await show.selectOption("published");
  await expect(addRows).toHaveCount(2);
  // Only variants with stock were read for the list.
  const variantReads = backend.reads.filter((r) => r.table === "product_variants" && r.query.includes("stock_qty=gt.0"));
  expect(variantReads.length).toBeGreaterThan(0);
});
