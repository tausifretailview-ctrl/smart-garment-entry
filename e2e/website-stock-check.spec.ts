import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, e2eOrganization } from "./support/mockBackend";

/**
 * Website → Theme → Check website stock (Dec 2026): with "Out of stock: remove from website" on,
 * the owner checks which products the website shows and how many pieces are in stock.
 */
const product = (id: string, product_name: string, brand: string) => ({
  id, organization_id: E2E_ORG_ID, product_name, brand, deleted_at: null,
});
const variant = (id: string, product_id: string, size: string, stock_qty: number) => ({
  id, product_id, organization_id: E2E_ORG_ID, size, color: null, stock_qty, deleted_at: null,
});

test("Check website stock: products with stock and their pieces; sold-out ones apart", async ({ page, backend }) => {
  const org = { ...e2eOrganization, settings: { optional_menus: { website: true }, storefront_hide_out_of_stock: { enabled: true } } };
  backend.tables.organizations = [org];
  backend.tables.organization_members = backend.tables.organization_members.map((m) => ({ ...m, organizations: org }));
  backend
    .addRows("website_products", [
      { id: "w1", organization_id: E2E_ORG_ID, product_id: "p1", variant_id: null, is_active: true },
      { id: "w2", organization_id: E2E_ORG_ID, product_id: "p2", variant_id: null, is_active: true },
      { id: "w3", organization_id: E2E_ORG_ID, product_id: "p3", variant_id: null, is_active: true },
    ])
    .addRows("products", [product("p1", "COTTON SHIRT", "ACME"), product("p2", "DENIM JEANS", "LEVIS"), product("p3", "KURTA", "FAB")])
    .addRows("product_variants", [
      variant("v11", "p1", "M", 3), variant("v12", "p1", "L", 2),
      variant("v21", "p2", "32", 0), variant("v22", "p2", "34", 0),
      variant("v31", "p3", "S", 9),
    ]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/website`);
  await page.getByRole("tab", { name: "Theme" }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const button = page.getByTestId("check-website-stock").filter({ visible: true });
  await button.scrollIntoViewIfNeeded();
  await button.click();

  const dialog = page.getByTestId("website-stock-dialog");
  await expect(dialog.getByTestId("website-stock-in")).toContainText("2 products · 14 pcs");
  await expect(dialog.getByTestId("website-stock-out")).toContainText("1 product");
  await expect(dialog.getByTestId("website-stock-out")).toContainText("not shown on the website");
  const rows = dialog.getByTestId("website-stock-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("KURTA");
  await expect(rows.first().getByTestId("website-stock-qty")).toHaveText("9 pcs");
  await expect(rows.nth(1)).toContainText("M 3");
  await page.screenshot({ path: test.info().outputPath("website-stock.png") });

  await dialog.getByTestId("website-stock-out").click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("DENIM JEANS");

  await dialog.getByLabel("Search website stock").fill("cotton");
  await dialog.getByTestId("website-stock-in").click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("COTTON SHIRT");
});
